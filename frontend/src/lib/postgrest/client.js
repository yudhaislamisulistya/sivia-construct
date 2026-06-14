/**
 * Centralised PostgREST client. All data access goes through here (via
 * repositories) — never call `fetch` directly from components.
 */
import { ENV } from "../../app/environment.js";
import { PostgrestError } from "./PostgrestError.js";

const DEFAULT_TIMEOUT = 20000;

/* ---- Auth token provider (set by the auth feature) -------------------------- */
let tokenProvider = () => null;
/** Register a function returning the current bearer token (or null). */
export function setAuthTokenProvider(fn) {
  tokenProvider = typeof fn === "function" ? fn : () => null;
}

/* ---- Listeners for global auth failures (401) ------------------------------- */
const authErrorListeners = new Set();
export function onAuthError(listener) {
  authErrorListeners.add(listener);
  return () => authErrorListeners.delete(listener);
}
function emitAuthError(err) {
  authErrorListeners.forEach((l) => {
    try { l(err); } catch { /* ignore */ }
  });
}

/* ---- Query string building -------------------------------------------------- */
/**
 * Build a PostgREST query string from a params object.
 * Values may be string | number | boolean | array (joined for `in`) and are
 * passed through as-is (caller is responsible for `op.value` formatting),
 * except `select`, `order`, `limit`, `offset` which are convenience keys.
 */
export function buildQueryString(params = {}) {
  const sp = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null) continue;
    if (Array.isArray(value)) {
      for (const v of value) sp.append(key, String(v));
    } else {
      sp.append(key, String(value));
    }
  }
  const qs = sp.toString();
  return qs ? `?${qs}` : "";
}

function parseContentRange(header) {
  // Format: "0-9/42" or "*/42" or "0-9/*"
  if (!header) return { from: null, to: null, total: null };
  const [range, totalStr] = header.split("/");
  const total = totalStr === "*" || totalStr === undefined ? null : Number(totalStr);
  if (range === "*") return { from: null, to: null, total };
  const [from, to] = range.split("-").map((n) => Number(n));
  return { from, to, total };
}

async function parseError(response) {
  let body;
  try {
    const text = await response.text();
    body = text ? JSON.parse(text) : null;
  } catch {
    body = null;
  }
  const message =
    (body && (body.message || body.error || body.msg)) ||
    `Request failed with status ${response.status}`;
  return new PostgrestError(message, {
    status: response.status,
    code: body?.code,
    details: body?.details,
    hint: body?.hint,
    kind: "http",
  });
}

/* ---- Core request ----------------------------------------------------------- */
/**
 * @param {string} path  e.g. "/projects" or "/rpc/fn"
 * @param {object} [opts]
 */
export async function request(path, opts = {}) {
  const {
    method = "GET",
    params,
    body,
    signal,
    prefer,
    range,
    headers: extraHeaders,
    timeout = DEFAULT_TIMEOUT,
    raw = false,
  } = opts;

  if (!ENV.postgrestUrl) {
    throw new PostgrestError("PostgREST URL is not configured (VITE_POSTGREST_URL).", {
      kind: "network",
    });
  }

  const url = `${ENV.postgrestUrl}${path}${buildQueryString(params)}`;

  const headers = {
    Accept: "application/json",
    ...extraHeaders,
  };
  if (body !== undefined) headers["Content-Type"] = "application/json";

  const token = tokenProvider();
  if (token) headers["Authorization"] = `Bearer ${token}`;

  const preferParts = [];
  if (prefer) preferParts.push(prefer);
  if (preferParts.length) headers["Prefer"] = preferParts.join(", ");

  if (range) {
    headers["Range-Unit"] = "items";
    headers["Range"] = range;
  }

  // Abort handling (caller signal + internal timeout)
  const controller = new AbortController();
  const timeoutId = timeout ? setTimeout(() => controller.abort(new DOMException("timeout", "TimeoutError")), timeout) : null;
  if (signal) {
    if (signal.aborted) controller.abort(signal.reason);
    else signal.addEventListener("abort", () => controller.abort(signal.reason), { once: true });
  }

  let response;
  try {
    response = await fetch(url, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal,
      mode: "cors",
    });
  } catch (err) {
    if (timeoutId) clearTimeout(timeoutId);
    if (err?.name === "TimeoutError") {
      throw new PostgrestError("Request timed out.", { kind: "timeout" });
    }
    if (err?.name === "AbortError") {
      throw new PostgrestError("Request aborted.", { kind: "aborted" });
    }
    throw new PostgrestError("Network request failed.", { kind: "network", details: err?.message });
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }

  if (!response.ok) {
    const err = await parseError(response);
    if (err.status === 401) emitAuthError(err);
    throw err;
  }

  const contentRange = parseContentRange(response.headers.get("Content-Range"));

  if (raw) return { response, contentRange };

  // 204 No Content
  if (response.status === 204) return { data: null, contentRange };

  let data;
  try {
    const text = await response.text();
    data = text ? JSON.parse(text) : null;
  } catch (err) {
    throw new PostgrestError("Failed to parse API response.", { kind: "parse", details: err?.message });
  }

  return { data, contentRange };
}

/* ---- Helpers ---------------------------------------------------------------- */

/** Select rows from a table/view. Returns { data, total, range }. */
export async function select(table, { params, signal, count } = {}) {
  const prefer = count ? `count=${count === true ? "exact" : count}` : undefined;
  const { data, contentRange } = await request(`/${table}`, { params, signal, prefer });
  return { data: data ?? [], total: contentRange.total, range: contentRange };
}

/** Select a single row. Uses Accept header for object. Returns the row or null. */
export async function selectOne(table, { params, signal } = {}) {
  const { data } = await request(`/${table}`, {
    params: { ...params, limit: 1 },
    signal,
    headers: { Accept: "application/vnd.pgrst.object+json" },
  });
  return data ?? null;
}

/** Insert one row, returning the representation. */
export async function insert(table, values, { signal, columns } = {}) {
  const params = columns ? { columns } : undefined;
  const { data } = await request(`/${table}`, {
    method: "POST",
    body: values,
    params,
    signal,
    prefer: "return=representation",
    headers: { Accept: "application/vnd.pgrst.object+json" },
  });
  return data;
}

/** Insert many rows, returning representations. */
export async function insertMany(table, rows, { signal } = {}) {
  const { data } = await request(`/${table}`, {
    method: "POST",
    body: rows,
    signal,
    prefer: "return=representation",
  });
  return data ?? [];
}

/** Update rows matching `filters` (PostgREST query params). Returns updated rows. */
export async function update(table, values, { params, signal, single = false } = {}) {
  const { data } = await request(`/${table}`, {
    method: "PATCH",
    body: values,
    params,
    signal,
    prefer: "return=representation",
    headers: single ? { Accept: "application/vnd.pgrst.object+json" } : undefined,
  });
  return data;
}

/** Delete rows matching `filters`. Returns deleted rows when return=representation. */
export async function remove(table, { params, signal, returnRepresentation = false } = {}) {
  const { data } = await request(`/${table}`, {
    method: "DELETE",
    params,
    signal,
    prefer: returnRepresentation ? "return=representation" : undefined,
  });
  return data;
}

/** Call a PostgREST RPC (stored function). */
export async function rpc(fn, args = {}, { signal, method = "POST", params } = {}) {
  if (method === "GET") {
    const { data } = await request(`/rpc/${fn}`, { method: "GET", params: { ...params, ...args }, signal });
    return data;
  }
  const { data } = await request(`/rpc/${fn}`, { method: "POST", body: args, signal });
  return data;
}

/** Count rows in a table matching filters (HEAD-like, returns number). */
export async function count(table, { params, signal } = {}) {
  const { contentRange } = await request(`/${table}`, {
    method: "GET",
    params: { ...params, select: "id", limit: 1 },
    signal,
    prefer: "count=exact",
  });
  return contentRange.total ?? 0;
}

export const postgrest = {
  request,
  select,
  selectOne,
  insert,
  insertMany,
  update,
  remove,
  rpc,
  count,
  buildQueryString,
};
