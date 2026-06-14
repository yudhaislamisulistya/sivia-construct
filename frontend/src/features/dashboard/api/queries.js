import { useQuery } from "@tanstack/react-query";
import { op } from "../../../lib/postgrest/filters.js";
import { projectsRepository } from "../../projects/api/projectsRepository.js";
import { analysisRunsRepository } from "../../analysis/api/queries.js";
import { designCheckItemsRepository } from "../../design-checks/api/queries.js";
import { moduleInstancesRepository } from "../../modules/api/instances.js";

async function safeCount(promise) {
  try { return await promise; } catch { return null; }
}

export function useDashboardStats() {
  return useQuery({
    queryKey: ["dashboard", "stats"],
    queryFn: async () => {
      const [projects, activeProjects, underReview, completedRuns, failedChecks, pendingApprovals] = await Promise.all([
        safeCount(projectsRepository.count({})),
        safeCount(projectsRepository.count({ project_status: op.eq("active") })),
        safeCount(moduleInstancesRepository.count({ status: op.eq("under_review") })),
        safeCount(analysisRunsRepository.count({ status: op.eq("completed") })),
        safeCount(designCheckItemsRepository.count({ check_status: op.eq("fail") })),
        safeCount(moduleInstancesRepository.count({ status: op.eq("under_review") })),
      ]);
      return { projects, activeProjects, underReview, completedRuns, failedChecks, pendingApprovals };
    },
    staleTime: 60_000,
  });
}

export function useRecentProjects(limit = 5) {
  return useQuery({
    queryKey: ["dashboard", "recent-projects", limit],
    queryFn: ({ signal }) => projectsRepository.list({ pageSize: limit, sort: { column: "updated_at", direction: "desc" }, signal }),
  });
}

export function useRecentRuns(limit = 6) {
  return useQuery({
    queryKey: ["dashboard", "recent-runs", limit],
    queryFn: ({ signal }) => analysisRunsRepository.list({ pageSize: limit, sort: { column: "created_at", direction: "desc" }, signal }),
  });
}
