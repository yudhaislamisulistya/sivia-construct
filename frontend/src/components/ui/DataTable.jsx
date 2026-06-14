import { ChevronUp, ChevronDown, ChevronsUpDown } from "lucide-react";
import { cn } from "../../utils/cn.js";
import { LoadingState, EmptyState } from "./States.jsx";
import { ErrorState } from "./States.jsx";

/**
 * Declarative data table.
 * columns: [{ key, header, align?, width?, sortable?, render?(row), className? }]
 * Supports server-side sorting via `sort` ({ column, direction }) + onSortChange.
 */
export function DataTable({
  columns,
  rows,
  getRowId = (r) => r.id,
  loading,
  error,
  onRetry,
  emptyTitle = "No data",
  emptyDescription,
  emptyIcon,
  emptyAction,
  sort,
  onSortChange,
  onRowClick,
  selectedId,
  compact = false,
  className,
}) {
  if (error) return <ErrorState error={error} onRetry={onRetry} />;

  function toggleSort(col) {
    if (!col.sortable || !onSortChange) return;
    const dir = sort?.column === col.key && sort?.direction === "asc" ? "desc" : "asc";
    onSortChange({ column: col.key, direction: dir });
  }

  return (
    <div className={cn("table-wrap", className)}>
      <table className={cn("table", compact && "table-compact")}>
        <thead>
          <tr>
            {columns.map((col) => {
              const isSorted = sort?.column === col.key;
              return (
                <th
                  key={col.key}
                  className={col.align === "right" ? "num" : undefined}
                  style={{ width: col.width, cursor: col.sortable ? "pointer" : undefined, userSelect: "none" }}
                  onClick={() => toggleSort(col)}
                  aria-sort={isSorted ? (sort.direction === "asc" ? "ascending" : "descending") : undefined}
                >
                  <span className="row gap-1" style={{ justifyContent: col.align === "right" ? "flex-end" : "flex-start" }}>
                    {col.header}
                    {col.sortable ? (
                      isSorted ? (
                        sort.direction === "asc" ? <ChevronUp size={12} /> : <ChevronDown size={12} />
                      ) : (
                        <ChevronsUpDown size={12} style={{ opacity: 0.5 }} />
                      )
                    ) : null}
                  </span>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {loading ? (
            <tr>
              <td colSpan={columns.length} style={{ padding: 0 }}>
                <LoadingState />
              </td>
            </tr>
          ) : !rows || rows.length === 0 ? (
            <tr>
              <td colSpan={columns.length} style={{ padding: 0 }}>
                <EmptyState icon={emptyIcon} title={emptyTitle} description={emptyDescription} action={emptyAction} />
              </td>
            </tr>
          ) : (
            rows.map((row) => {
              const id = getRowId(row);
              return (
                <tr
                  key={id}
                  className={cn(selectedId === id && "is-selected")}
                  onClick={onRowClick ? () => onRowClick(row) : undefined}
                  style={{ cursor: onRowClick ? "pointer" : undefined }}
                >
                  {columns.map((col) => (
                    <td key={col.key} className={cn(col.align === "right" && "num", col.className)} style={{ width: col.width }}>
                      {col.render ? col.render(row) : row[col.key] ?? "—"}
                    </td>
                  ))}
                </tr>
              );
            })
          )}
        </tbody>
      </table>
    </div>
  );
}

export function Pagination({ page, pageSize, total, onPageChange, className }) {
  if (!total || total <= pageSize) return null;
  const pages = Math.ceil(total / pageSize);
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(page * pageSize, total);
  return (
    <div className={cn("between", className)} style={{ marginTop: "var(--space-3)" }}>
      <span className="text-xs text-muted tabular">
        {from}–{to} of {total}
      </span>
      <div className="row gap-1">
        <button className="btn btn-sm btn-subtle" disabled={page <= 1} onClick={() => onPageChange(page - 1)}>Prev</button>
        <span className="text-xs text-muted tabular" style={{ padding: "0 8px" }}>{page} / {pages}</span>
        <button className="btn btn-sm btn-subtle" disabled={page >= pages} onClick={() => onPageChange(page + 1)}>Next</button>
      </div>
    </div>
  );
}
