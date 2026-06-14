import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { createRepository, makeKeys } from "../../../lib/repository.js";
import { op } from "../../../lib/postgrest/filters.js";

export const modelsRepository = createRepository("structural_models", { defaultOrder: "created_at.desc.nullslast" });
export const nodesRepository = createRepository("structural_nodes", { defaultOrder: "node_number.asc" });
export const elementsRepository = createRepository("structural_elements", {
  defaultSelect: "*,material:materials(code,name,elastic_modulus),section:section_profiles(code,name,area,moment_inertia_x,moment_inertia_y)",
  defaultOrder: "element_number.asc",
});
export const supportsRepository = createRepository("supports", { defaultOrder: "created_at.asc" });
export const releasesRepository = createRepository("element_releases", { defaultOrder: "created_at.asc" });
export const loadCasesRepository = createRepository("load_cases", { defaultOrder: "code.asc" });
export const loadCombinationsRepository = createRepository("load_combinations", { defaultOrder: "code.asc" });
export const nodalLoadsRepository = createRepository("nodal_loads", { defaultOrder: "created_at.asc" });
export const elementLoadsRepository = createRepository("element_loads", { defaultOrder: "created_at.asc" });

export const modelKeys = makeKeys("structural-models");

export function useStructuralModels({ revisionId, projectId } = {}) {
  const filters = {};
  if (revisionId) filters.module_instance_revision_id = op.eq(revisionId);
  if (projectId) filters.project_id = op.eq(projectId);
  return useQuery({
    queryKey: modelKeys.list({ revisionId, projectId }),
    queryFn: ({ signal }) => modelsRepository.list({ filters, pageSize: 50, signal }),
    enabled: Boolean(revisionId || projectId),
  });
}

export function useStructuralModel(modelId) {
  return useQuery({
    queryKey: modelKeys.detail(modelId),
    queryFn: ({ signal }) => modelsRepository.get(modelId, { signal }),
    enabled: Boolean(modelId),
  });
}

function childHook(repo, fk, name) {
  return (modelId, extra = {}) =>
    useQuery({
      queryKey: modelKeys.sub(modelId, name, extra),
      queryFn: ({ signal }) => repo.list({ filters: { [fk]: op.eq(modelId), ...extra.filters }, pageSize: extra.pageSize ?? 1000, signal }),
      enabled: Boolean(modelId),
    });
}

export const useNodes = childHook(nodesRepository, "structural_model_id", "nodes");
export const useElements = childHook(elementsRepository, "structural_model_id", "elements");
export const useSupports = childHook(supportsRepository, "structural_model_id", "supports");
export const useLoadCases = childHook(loadCasesRepository, "structural_model_id", "load_cases");
export const useLoadCombinations = childHook(loadCombinationsRepository, "structural_model_id", "load_combinations");

/* ---------------------------------------------------------------------------
 * Mutations (create / update / delete). Work in demo mode (write to fixtures)
 * and against the real DB. Each invalidates the relevant model child query.
 * ------------------------------------------------------------------------- */
const childKey = (modelId, name) => [...modelKeys.detail(modelId), name];

export function useCreateModel() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (values) => modelsRepository.create(values),
    onSuccess: (_d, v) => {
      qc.invalidateQueries({ queryKey: modelKeys.lists() });
      if (v?.module_instance_revision_id) qc.invalidateQueries({ queryKey: modelKeys.list({ revisionId: v.module_instance_revision_id }) });
    },
  });
}

function useChildCreate(repo, modelId, name, fk = "structural_model_id") {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (values) => repo.create({ [fk]: modelId, ...values }),
    onSuccess: () => qc.invalidateQueries({ queryKey: childKey(modelId, name) }),
  });
}
function useChildUpdate(repo, modelId, name) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, values }) => repo.update(id, values),
    onSuccess: () => qc.invalidateQueries({ queryKey: childKey(modelId, name) }),
  });
}
function useChildDelete(repo, modelId, name) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id) => repo.remove(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: childKey(modelId, name) }),
  });
}

export const useCreateNode = (m) => useChildCreate(nodesRepository, m, "nodes");
export const useUpdateNode = (m) => useChildUpdate(nodesRepository, m, "nodes");
export const useDeleteNode = (m) => useChildDelete(nodesRepository, m, "nodes");
export const useCreateElement = (m) => useChildCreate(elementsRepository, m, "elements");
export const useUpdateElement = (m) => useChildUpdate(elementsRepository, m, "elements");
export const useDeleteElement = (m) => useChildDelete(elementsRepository, m, "elements");
export const useCreateSupport = (m) => useChildCreate(supportsRepository, m, "supports");
export const useDeleteSupport = (m) => useChildDelete(supportsRepository, m, "supports");
export const useCreateLoadCase = (m) => useChildCreate(loadCasesRepository, m, "load_cases");
export const useDeleteLoadCase = (m) => useChildDelete(loadCasesRepository, m, "load_cases");

export function useCreateNodalLoad(modelId, loadCaseId) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (values) => nodalLoadsRepository.create({ load_case_id: loadCaseId, ...values }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["nodal-loads"] }); qc.invalidateQueries({ queryKey: childKey(modelId, "nodes") }); },
  });
}
export function useCreateElementLoad(modelId, loadCaseId) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (values) => elementLoadsRepository.create({ load_case_id: loadCaseId, ...values }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["element-loads"] }),
  });
}

export function useNodalLoads(loadCaseId) {
  return useQuery({
    queryKey: makeKeys("nodal-loads").list({ loadCaseId }),
    queryFn: ({ signal }) => nodalLoadsRepository.list({ filters: { load_case_id: op.eq(loadCaseId) }, pageSize: 1000, signal }),
    enabled: Boolean(loadCaseId),
  });
}
export function useElementLoads(loadCaseId) {
  return useQuery({
    queryKey: makeKeys("element-loads").list({ loadCaseId }),
    queryFn: ({ signal }) => elementLoadsRepository.list({ filters: { load_case_id: op.eq(loadCaseId) }, pageSize: 1000, signal }),
    enabled: Boolean(loadCaseId),
  });
}
