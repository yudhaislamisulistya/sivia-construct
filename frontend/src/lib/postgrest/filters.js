/**
 * Helpers that produce PostgREST operator strings (`op.value`) and common
 * query-param fragments. Keeps repositories declarative and consistent.
 */

const enc = (v) => (v === null ? "null" : String(v));

export const op = {
  eq: (v) => `eq.${enc(v)}`,
  neq: (v) => `neq.${enc(v)}`,
  gt: (v) => `gt.${enc(v)}`,
  gte: (v) => `gte.${enc(v)}`,
  lt: (v) => `lt.${enc(v)}`,
  lte: (v) => `lte.${enc(v)}`,
  like: (v) => `like.${v}`,
  ilike: (v) => `ilike.${v}`,
  // case-insensitive "contains" search
  contains: (v) => `ilike.*${v}*`,
  in: (arr) => `in.(${arr.map(enc).join(",")})`,
  is: (v) => `is.${enc(v)}`,
  not: (operator, v) => `not.${operator}.${enc(v)}`,
  cs: (v) => `cs.${v}`, // contains (arrays/jsonb)
  fts: (v) => `fts.${v}`,
};

/** Build an `order` value: orderBy("updated_at","desc") -> "updated_at.desc". */
export function orderBy(column, direction = "asc", { nullsLast = true } = {}) {
  const dir = direction === "desc" ? "desc" : "asc";
  return `${column}.${dir}${nullsLast ? ".nullslast" : ""}`;
}

/** Compose multiple order clauses. */
export function order(...clauses) {
  return clauses.filter(Boolean).join(",");
}

/** Page params from a 1-based page number and page size. */
export function paginate(page = 1, pageSize = 25) {
  const p = Math.max(1, Number(page) || 1);
  const size = Math.max(1, Number(pageSize) || 25);
  return { limit: size, offset: (p - 1) * size };
}

/** Convenience: only-non-deleted filter for soft-delete tables. */
export const notDeleted = { deleted_at: "is.null" };
