import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { createRepository, makeKeys } from "../../../lib/repository.js";
import { op } from "../../../lib/postgrest/filters.js";

export const analysisRunsRepository = createRepository("analysis_runs", {
  defaultSelect: "*,structural_model:structural_models(id,name,project_id)",
  searchColumns: ["run_name", "solver_name"],
  defaultOrder: "created_at.desc.nullslast",
});
export const runCasesRepository = createRepository("analysis_run_cases", { defaultOrder: "created_at.asc" });
export const calculationStepsRepository = createRepository("calculation_steps", { defaultOrder: "sequence_number.asc" });
export const matricesRepository = createRepository("analysis_matrices", { defaultOrder: "created_at.asc" });
export const messagesRepository = createRepository("analysis_messages", { defaultOrder: "created_at.asc" });

export const analysisKeys = makeKeys("analysis-runs");

export function useAnalysisRuns({ modelId, status, sort, page = 1, pageSize = 25 } = {}) {
  const filters = {};
  if (modelId) filters.structural_model_id = op.eq(modelId);
  if (status) filters.status = op.eq(status);
  return useQuery({
    queryKey: analysisKeys.list({ modelId, status, sort, page, pageSize }),
    queryFn: ({ signal }) => analysisRunsRepository.list({ filters, sort, page, pageSize, count: true, signal }),
    placeholderData: (p) => p,
  });
}

/** Runs for a whole project (via inner-join filter on the owning model). */
export function useProjectAnalysisRuns(projectId, { page = 1, pageSize = 50 } = {}) {
  return useQuery({
    queryKey: analysisKeys.list({ projectId, page, pageSize }),
    queryFn: ({ signal }) =>
      analysisRunsRepository.list({
        select: "*,structural_models!inner(name,project_id)",
        filters: { "structural_models.project_id": op.eq(projectId) },
        page, pageSize, count: true, signal,
      }),
    enabled: Boolean(projectId),
    placeholderData: (p) => p,
  });
}

export function useAnalysisRun(runId) {
  return useQuery({
    queryKey: analysisKeys.detail(runId),
    queryFn: ({ signal }) => analysisRunsRepository.get(runId, { signal }),
    enabled: Boolean(runId),
  });
}

export function useRunCases(runId) {
  return useQuery({
    queryKey: analysisKeys.sub(runId, "cases"),
    queryFn: ({ signal }) => runCasesRepository.list({ filters: { analysis_run_id: op.eq(runId) }, signal }),
    enabled: Boolean(runId),
  });
}

export function useCalculationSteps(runId) {
  return useQuery({
    queryKey: analysisKeys.sub(runId, "steps"),
    queryFn: ({ signal }) => calculationStepsRepository.list({ filters: { analysis_run_id: op.eq(runId) }, pageSize: 500, signal }),
    enabled: Boolean(runId),
  });
}

export function useAnalysisMatrices(runId) {
  return useQuery({
    queryKey: analysisKeys.sub(runId, "matrices"),
    queryFn: ({ signal }) => matricesRepository.list({ filters: { analysis_run_id: op.eq(runId) }, pageSize: 200, signal }),
    enabled: Boolean(runId),
  });
}

export function useAnalysisMessages(runId) {
  return useQuery({
    queryKey: analysisKeys.sub(runId, "messages"),
    queryFn: ({ signal }) => messagesRepository.list({ filters: { analysis_run_id: op.eq(runId) }, pageSize: 200, signal }),
    enabled: Boolean(runId),
  });
}

export function useCreateAnalysisRun() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (values) => analysisRunsRepository.create(values),
    onSuccess: () => qc.invalidateQueries({ queryKey: analysisKeys.lists() }),
  });
}
