/**
 * In-memory resolver for the demo data layer. Mimics the subset of PostgREST
 * query behaviour the app uses: op-filters (eq/in/is/ilike/gt(e)/lt(e)/neq),
 * dotted embedded-column filters, free-text search, sort and pagination.
 * Rows pre-embed their relations (see fixtures.js).
 */
import { DEMO } from "./fixtures.js";

let _seq = 1;
function genId() {
  return `demo-new-${Date.now()}-${_seq++}`;
}

function getField(row, key) {
  if (!key.includes(".")) return row[key];
  return key.split(".").reduce((acc, part) => (acc == null ? acc : acc[part]), row);
}

function matchFilter(row, key, opval) {
  if (typeof opval !== "string") return true;
  const idx = opval.indexOf(".");
  const op = idx === -1 ? "eq" : opval.slice(0, idx);
  const raw = idx === -1 ? opval : opval.slice(idx + 1);
  const field = getField(row, key);

  switch (op) {
    case "eq": return String(field) === raw;
    case "neq": return String(field) !== raw;
    case "is": return raw === "null" ? field == null : raw === "true" ? field === true : raw === "false" ? field === false : true;
    case "in": {
      const list = raw.replace(/^\(|\)$/g, "").split(",").map((s) => s.trim());
      return list.includes(String(field));
    }
    case "ilike": {
      const needle = raw.replace(/\*/g, "").toLowerCase();
      return String(field ?? "").toLowerCase().includes(needle);
    }
    case "gt": return Number(field) > Number(raw);
    case "gte": return Number(field) >= Number(raw);
    case "lt": return Number(field) < Number(raw);
    case "lte": return Number(field) <= Number(raw);
    default: return true;
  }
}

function applyFilters(rows, filters = {}) {
  let out = rows;
  for (const [key, opval] of Object.entries(filters)) {
    if (opval === undefined || opval === null || opval === "") continue;
    out = out.filter((r) => matchFilter(r, key, opval));
  }
  return out;
}

function applySearch(rows, search, columns = []) {
  const q = (search || "").trim().toLowerCase();
  if (!q || !columns.length) return rows;
  return rows.filter((r) => columns.some((c) => String(r[c] ?? "").toLowerCase().includes(q)));
}

function applySort(rows, sort) {
  if (!sort?.column) return rows;
  const dir = sort.direction === "desc" ? -1 : 1;
  return [...rows].sort((a, b) => {
    const av = a[sort.column], bv = b[sort.column];
    if (av == null) return 1;
    if (bv == null) return -1;
    return av < bv ? -dir : av > bv ? dir : 0;
  });
}

export const demoResolver = {
  has(table) {
    return Boolean(DEMO[table]);
  },
  list(table, { filters, search, searchColumns, sort, page, pageSize } = {}) {
    const all = DEMO[table] || [];
    let rows = applyFilters(all, filters);
    rows = applySearch(rows, search, searchColumns);
    rows = applySort(rows, sort);
    const total = rows.length;
    if (page && pageSize) {
      const start = (page - 1) * pageSize;
      rows = rows.slice(start, start + pageSize);
    } else if (pageSize) {
      rows = rows.slice(0, pageSize);
    }
    return { data: rows, total };
  },
  get(table, id, idColumn = "id") {
    return (DEMO[table] || []).find((r) => String(r[idColumn]) === String(id)) || null;
  },
  getBy(table, column, value) {
    return (DEMO[table] || []).find((r) => String(r[column]) === String(value)) || null;
  },
  count(table, filters = {}) {
    return applyFilters(DEMO[table] || [], filters).length;
  },
  create(table, values) {
    const ts = new Date().toISOString();
    const row = { id: genId(), created_at: ts, updated_at: ts, ...values };
    // New module instances must look like the seeded ones: carry the `module`
    // embed (workspace routing keys on instance.module.code) and an initial
    // revision (the workspace binds its structural model to current_revision_id).
    if (table === "project_module_instances") {
      if (!row.module && row.engineering_module_id) {
        const mod = (DEMO.engineering_modules || []).find((m) => String(m.id) === String(row.engineering_module_id));
        if (mod) row.module = { code: mod.code, name: mod.name, method_name: mod.method_name };
      }
      if (!row.current_revision_id) {
        const rev = { id: genId(), module_instance_id: row.id, revision_number: 1, revision_code: "R1", revision_status: "draft", created_by: "demo-user", created_at: ts, updated_at: ts };
        if (DEMO.module_instance_revisions) DEMO.module_instance_revisions.unshift(rev);
        row.current_revision_id = rev.id;
      }
    }
    // Elements embed material/section (the solver + tables read these); resolve
    // them from the demo reference library when only the id is provided.
    if (table === "structural_elements") {
      if (row.material_id && !row.material) {
        const m = (DEMO.materials || []).find((x) => String(x.id) === String(row.material_id));
        if (m) row.material = { code: m.code, name: m.name, elastic_modulus: m.elastic_modulus };
      }
      if (row.section_profile_id && !row.section) {
        const s = (DEMO.section_profiles || []).find((x) => String(x.id) === String(row.section_profile_id));
        if (s) row.section = { code: s.code, name: s.name, area: s.area, moment_inertia_x: s.moment_inertia_x, moment_inertia_y: s.moment_inertia_y };
      }
    }
    if (DEMO[table]) DEMO[table].unshift(row);
    return row;
  },
  update(table, id, values, idColumn = "id") {
    const row = (DEMO[table] || []).find((r) => String(r[idColumn]) === String(id));
    if (row) Object.assign(row, values, { updated_at: new Date().toISOString() });
    return row || { id, ...values };
  },
  remove(table, id, idColumn = "id") {
    const arr = DEMO[table];
    if (arr) {
      const i = arr.findIndex((r) => String(r[idColumn]) === String(id));
      if (i >= 0) arr.splice(i, 1);
    }
    return null;
  },
};
