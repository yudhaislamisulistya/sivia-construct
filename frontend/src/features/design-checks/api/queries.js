import { useQuery } from "@tanstack/react-query";
import { createRepository, makeKeys } from "../../../lib/repository.js";
import { op } from "../../../lib/postgrest/filters.js";

export const designCheckSetsRepository = createRepository("design_check_sets", {
  defaultSelect: "*,standard:engineering_standards(code,name)",
  defaultOrder: "created_at.desc.nullslast",
});
export const designCheckItemsRepository = createRepository("design_check_items", {
  defaultSelect: "*,element:structural_elements(element_number,element_code)",
  searchColumns: ["check_name", "check_code"],
  defaultOrder: "dc_ratio.desc.nullslast",
});

export const checkKeys = makeKeys("design-checks");

export function useDesignCheckSets({ projectId, analysisRunId } = {}) {
  const filters = {};
  if (projectId) filters.project_id = op.eq(projectId);
  if (analysisRunId) filters.analysis_run_id = op.eq(analysisRunId);
  return useQuery({
    queryKey: checkKeys.list({ projectId, analysisRunId }),
    queryFn: ({ signal }) => designCheckSetsRepository.list({ filters, pageSize: 100, signal }),
    enabled: Boolean(projectId || analysisRunId),
  });
}

export function useDesignCheckItems({ setId, status, category, search, sort, page = 1, pageSize = 50 } = {}) {
  const filters = {};
  if (setId) filters.design_check_set_id = op.eq(setId);
  if (status) filters.check_status = op.eq(status);
  if (category) filters.check_category = op.eq(category);
  return useQuery({
    queryKey: checkKeys.sub(setId || "all", "items", { status, category, search, sort, page, pageSize }),
    queryFn: ({ signal }) => designCheckItemsRepository.list({ filters, search, sort, page, pageSize, count: true, signal }),
    enabled: Boolean(setId),
    placeholderData: (p) => p,
  });
}
