import { useQuery } from "@tanstack/react-query";
import { createRepository, makeKeys } from "../../../lib/repository.js";
import { op } from "../../../lib/postgrest/filters.js";

export const reportsRepository = createRepository("reports", {
  defaultSelect: "*,file:files(id,public_url,original_name)",
  searchColumns: ["title", "report_code"],
  defaultOrder: "created_at.desc.nullslast",
});
export const reportKeys = makeKeys("reports");

export function useReports({ projectId, status } = {}) {
  const filters = {};
  if (projectId) filters.project_id = op.eq(projectId);
  if (status) filters.status = op.eq(status);
  return useQuery({
    queryKey: reportKeys.list({ projectId, status }),
    queryFn: ({ signal }) => reportsRepository.list({ filters, pageSize: 100, count: true, signal }),
    enabled: Boolean(projectId),
  });
}

export function useReport(reportId) {
  return useQuery({
    queryKey: reportKeys.detail(reportId),
    queryFn: ({ signal }) => reportsRepository.get(reportId, { signal }),
    enabled: Boolean(reportId),
  });
}
