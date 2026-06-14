import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { makeKeys } from "../../../lib/repository.js";
import { op } from "../../../lib/postgrest/filters.js";
import { projectsRepository, projectMembersRepository } from "./projectsRepository.js";

export const projectKeys = makeKeys("projects");

export function useProjects({ search, status, type, sort, page = 1, pageSize = 24 } = {}) {
  const filters = {};
  if (status) filters.project_status = op.eq(status);
  if (type) filters.project_type = op.eq(type);
  const params = { search, filters, sort, page, pageSize, count: true };
  return useQuery({
    queryKey: projectKeys.list({ search, status, type, sort, page, pageSize }),
    queryFn: ({ signal }) => projectsRepository.list({ ...params, signal }),
    placeholderData: (prev) => prev,
  });
}

export function useProject(projectId) {
  return useQuery({
    queryKey: projectKeys.detail(projectId),
    queryFn: ({ signal }) => projectsRepository.get(projectId, { signal }),
    enabled: Boolean(projectId),
  });
}

export function useProjectMembers(projectId) {
  return useQuery({
    queryKey: projectKeys.sub(projectId, "members"),
    queryFn: ({ signal }) => projectMembersRepository.list({ filters: { project_id: op.eq(projectId) }, signal }),
    enabled: Boolean(projectId),
  });
}

export function useCreateProject() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (values) => projectsRepository.create(values),
    onSuccess: () => qc.invalidateQueries({ queryKey: projectKeys.lists() }),
  });
}

export function useUpdateProject(projectId) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (values) => projectsRepository.update(projectId, values),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: projectKeys.detail(projectId) });
      qc.invalidateQueries({ queryKey: projectKeys.lists() });
    },
  });
}

export function useDeleteProject() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (projectId) => projectsRepository.remove(projectId),
    onSuccess: () => qc.invalidateQueries({ queryKey: projectKeys.lists() }),
  });
}
