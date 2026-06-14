import { useState } from "react";
import { toast } from "sonner";
import { FolderOpen, Download, Copy, FileBox } from "lucide-react";
import { useFiles } from "../api/queries.js";
import { formatRelative } from "../../../lib/formatting/dates.js";
import { SearchInput, FilterBar } from "../../../components/ui/SearchInput.jsx";
import { DataTable, Pagination } from "../../../components/ui/DataTable.jsx";
import { Banner } from "../../../components/construct/Banners.jsx";

function formatBytes(n) {
  if (n == null) return "—";
  const u = ["B", "KB", "MB", "GB"]; let i = 0; let v = Number(n);
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
  return `${v.toFixed(i ? 1 : 0)} ${u[i]}`;
}

export function FilesPanel({ projectId }) {
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const pageSize = 40;
  const { data, isLoading, error, refetch } = useFiles({ projectId, search, page, pageSize });
  const rows = data?.data ?? [];

  function copyUrl(url) {
    navigator.clipboard?.writeText(url).then(() => toast.success("URL copied")).catch(() => {});
  }

  const columns = [
    { key: "original_name", header: "Name", render: (r) => <span className="row gap-2"><FileBox size={15} className="text-subtle" /> <span className="font-medium truncate">{r.original_name || r.stored_name}</span></span> },
    { key: "file_extension", header: "Type", width: 80, render: (r) => <span className="mono text-xs uppercase">{r.file_extension || "—"}</span> },
    { key: "file_size", header: "Size", align: "right", render: (r) => <span className="mono text-xs">{formatBytes(r.file_size)}</span> },
    { key: "uploaded_by_user", header: "By", render: (r) => r.uploaded_by_user?.full_name || "—" },
    { key: "created_at", header: "Uploaded", render: (r) => <span className="text-xs text-muted">{formatRelative(r.created_at)}</span> },
    { key: "actions", header: "", align: "right", render: (r) => (
      <span className="row gap-1" style={{ justifyContent: "flex-end" }} onClick={(e) => e.stopPropagation()}>
        {r.public_url ? <button className="btn btn-sm btn-ghost btn-icon" onClick={() => copyUrl(r.public_url)} aria-label="Copy URL"><Copy size={14} /></button> : null}
        {r.public_url ? <a href={r.public_url} target="_blank" rel="noreferrer" className="btn btn-sm btn-ghost btn-icon" aria-label="Download"><Download size={14} /></a> : null}
      </span>
    ) },
  ];
  return (
    <div className="col gap-3">
      <Banner icon={FolderOpen} tone="neutral" title="Object storage adapter not configured">
        File metadata is read from the database. Binary upload/download requires a configured StorageAdapter — large binaries are never stored in PostgreSQL.
      </Banner>
      <FilterBar><SearchInput value={search} onChange={(v) => { setSearch(v); setPage(1); }} placeholder="Search files…" /></FilterBar>
      <DataTable columns={columns} rows={rows} loading={isLoading} error={error} onRetry={refetch} compact emptyTitle="No files" emptyIcon={FolderOpen} />
      <Pagination page={page} pageSize={pageSize} total={data?.total ?? 0} onPageChange={setPage} />
    </div>
  );
}
