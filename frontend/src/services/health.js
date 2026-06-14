import { request } from "../lib/postgrest/index.js";

/**
 * Lightweight health check against a public catalog endpoint. Returns timing +
 * a coarse status. web_anon can read unit_definitions per the DB RLS policies.
 */
export async function checkHealth(signal) {
  const started = performance.now();
  try {
    await request("/unit_definitions", { params: { select: "code", limit: 1 }, signal, timeout: 8000 });
    const ms = Math.round(performance.now() - started);
    return { status: ms > 1500 ? "degraded" : "connected", responseTime: ms };
  } catch (err) {
    const ms = Math.round(performance.now() - started);
    if (err?.status === 401) return { status: "auth-required", responseTime: ms, error: err };
    if (err?.isNetwork) return { status: "disconnected", responseTime: ms, error: err };
    // a 4xx other than 401 still means the server answered
    if (err?.status >= 400 && err.status < 500) return { status: "degraded", responseTime: ms, error: err };
    return { status: "disconnected", responseTime: ms, error: err };
  }
}

/** Probe schema availability for a given table (used by the connection page). */
export async function checkTable(table, signal) {
  try {
    await request(`/${table}`, { params: { select: "*", limit: 0 }, signal, timeout: 8000, prefer: "count=exact" });
    return true;
  } catch {
    return false;
  }
}
