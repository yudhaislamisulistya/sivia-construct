import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { createRepository, makeKeys } from "../../../lib/repository.js";
import { op } from "../../../lib/postgrest/filters.js";

export const moduleInstancesRepository = createRepository("project_module_instances", {
  defaultSelect: "*,module:engineering_modules(code,name,method_name)",
  searchColumns: ["name", "instance_code"],
  defaultOrder: "updated_at.desc.nullslast",
  softDelete: true,
});

export const revisionsRepository = createRepository("module_instance_revisions", {
  defaultSelect: "*",
  defaultOrder: "revision_number.desc",
});

export const instanceKeys = makeKeys("module-instances");
export const revisionKeys = makeKeys("module-revisions");

export function useProjectModuleInstances(projectId) {
  return useQuery({
    queryKey: instanceKeys.list({ projectId }),
    queryFn: ({ signal }) => moduleInstancesRepository.list({ filters: { project_id: op.eq(projectId) }, pageSize: 100, signal }),
    enabled: Boolean(projectId),
  });
}

export function useModuleInstance(instanceId) {
  return useQuery({
    queryKey: instanceKeys.detail(instanceId),
    queryFn: ({ signal }) => moduleInstancesRepository.get(instanceId, { signal }),
    enabled: Boolean(instanceId),
  });
}

export function useInstanceRevisions(instanceId) {
  return useQuery({
    queryKey: revisionKeys.list({ instanceId }),
    queryFn: ({ signal }) => revisionsRepository.list({ filters: { module_instance_id: op.eq(instanceId) }, signal }),
    enabled: Boolean(instanceId),
  });
}

export function useRevision(revisionId) {
  return useQuery({
    queryKey: revisionKeys.detail(revisionId),
    queryFn: ({ signal }) => revisionsRepository.get(revisionId, { signal }),
    enabled: Boolean(revisionId),
  });
}

export const instanceParametersRepository = createRepository("module_instance_parameters", {
  defaultSelect: "*,definition:module_parameter_definitions(label,parameter_group,unit_id)",
  defaultOrder: "created_at.asc",
});

export function useInstanceParameters(revisionId) {
  return useQuery({
    queryKey: revisionKeys.sub(revisionId, "parameters"),
    queryFn: ({ signal }) => instanceParametersRepository.list({ filters: { module_instance_revision_id: op.eq(revisionId) }, pageSize: 500, signal }),
    enabled: Boolean(revisionId),
  });
}

export function useSaveInstanceParameter(revisionId) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (values) => instanceParametersRepository.create({ module_instance_revision_id: revisionId, source: "user", ...values }),
    onSuccess: () => qc.invalidateQueries({ queryKey: revisionKeys.sub(revisionId, "parameters") }),
  });
}

export function useCreateModuleInstance() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (values) => moduleInstancesRepository.create(values),
    onSuccess: (_d, vars) => qc.invalidateQueries({ queryKey: instanceKeys.list({ projectId: vars?.project_id }) }),
  });
}
