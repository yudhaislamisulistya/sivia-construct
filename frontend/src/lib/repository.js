/**
 * Generic repository factory over the PostgREST client. Domain repositories are
 * thin wrappers around this so every table follows the same list/get/CRUD shape.
 */
import { select, selectOne, insert, update as pgUpdate, remove as pgRemove, count as pgCount } from "./postgrest/client.js";
import { op, order as orderClause, orderBy, paginate, notDeleted } from "./postgrest/filters.js";
import { isDemoActive } from "./demo/state.js";
import { demoResolver } from "./demo/resolver.js";

/**
 * @param {string} table
 * @param {object} [config]
 * @param {string} [config.defaultSelect]  default `select` columns/embeds
 * @param {string[]} [config.searchColumns] columns OR-searched by free text
 * @param {string} [config.defaultOrder]   default order clause
 * @param {boolean} [config.softDelete]    table has deleted_at
 */
export function createRepository(table, config = {}) {
  const {
    defaultSelect = "*",
    searchColumns = [],
    defaultOrder,
    softDelete = false,
  } = config;

  function buildParams({ filters = {}, search, sort, page, pageSize, select: sel, embed } = {}) {
    const params = {};
    params.select = embed ? `${sel || defaultSelect},${embed}` : sel || defaultSelect;

    // explicit filters: { column: 'op.value' }
    for (const [k, v] of Object.entries(filters)) {
      if (v !== undefined && v !== null && v !== "") params[k] = v;
    }
    if (softDelete && filters.deleted_at === undefined) params.deleted_at = notDeleted.deleted_at;

    // free-text search across searchColumns using PostgREST `or=`
    if (search && searchColumns.length) {
      const cleaned = String(search).replace(/[(),]/g, " ").trim();
      if (cleaned) params.or = `(${searchColumns.map((c) => `${c}.ilike.*${cleaned}*`).join(",")})`;
    }

    // sorting
    if (sort?.column) params.order = orderBy(sort.column, sort.direction);
    else if (defaultOrder) params.order = defaultOrder;

    // pagination
    if (page && pageSize) {
      const { limit, offset } = paginate(page, pageSize);
      params.limit = limit;
      params.offset = offset;
    } else if (pageSize) {
      params.limit = pageSize;
    }
    return params;
  }

  const demo = () => isDemoActive() && demoResolver.has(table);

  return {
    table,
    async list(args = {}) {
      if (demo()) return demoResolver.list(table, { ...args, searchColumns });
      const params = buildParams(args);
      const { data, total } = await select(table, { params, signal: args.signal, count: args.count ? "exact" : undefined });
      return { data, total };
    },
    async get(id, { select: sel, embed, signal, idColumn = "id" } = {}) {
      if (demo()) return demoResolver.get(table, id, idColumn);
      const params = { [idColumn]: op.eq(id), select: embed ? `${sel || defaultSelect},${embed}` : sel || defaultSelect };
      return selectOne(table, { params, signal });
    },
    async getBy(column, value, { select: sel, signal } = {}) {
      if (demo()) return demoResolver.getBy(table, column, value);
      return selectOne(table, { params: { [column]: op.eq(value), select: sel || defaultSelect }, signal });
    },
    async create(values, { signal } = {}) {
      if (demo()) return demoResolver.create(table, values);
      return insert(table, values, { signal });
    },
    async update(id, values, { signal, idColumn = "id" } = {}) {
      if (demo()) return demoResolver.update(table, id, values, idColumn);
      return pgUpdate(table, values, { params: { [idColumn]: op.eq(id) }, signal, single: true });
    },
    async remove(id, { signal, idColumn = "id", hard = false } = {}) {
      if (demo()) return demoResolver.remove(table, id, idColumn);
      if (softDelete && !hard) {
        return pgUpdate(table, { deleted_at: new Date().toISOString() }, { params: { [idColumn]: op.eq(id) }, signal, single: true });
      }
      return pgRemove(table, { params: { [idColumn]: op.eq(id) }, signal });
    },
    async count(filters = {}, { signal } = {}) {
      if (demo()) return demoResolver.count(table, filters);
      const params = {};
      for (const [k, v] of Object.entries(filters)) if (v != null) params[k] = v;
      if (softDelete && filters.deleted_at === undefined) params.deleted_at = notDeleted.deleted_at;
      return pgCount(table, { params, signal });
    },
    buildParams,
  };
}

export { op, orderBy, orderClause, paginate };

/**
 * Query-key factory builder. Produces stable, structured keys for TanStack Query.
 *   const keys = makeKeys('projects');
 *   keys.all -> ['projects']
 *   keys.list(filters) -> ['projects','list',filters]
 *   keys.detail(id) -> ['projects','detail',id]
 */
export function makeKeys(scope) {
  return {
    all: [scope],
    lists: () => [scope, "list"],
    list: (params) => [scope, "list", params ?? {}],
    details: () => [scope, "detail"],
    detail: (id) => [scope, "detail", id],
    sub: (id, name, params) => [scope, "detail", id, name, params ?? {}],
  };
}
