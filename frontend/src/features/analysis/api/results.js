import { useQuery } from "@tanstack/react-query";
import { createRepository, makeKeys } from "../../../lib/repository.js";
import { op } from "../../../lib/postgrest/filters.js";

export const displacementResultsRepository = createRepository("node_displacement_results", { defaultSelect: "*,node:structural_nodes(node_number,node_code)", defaultOrder: "id.asc", softDelete: false });
export const reactionResultsRepository = createRepository("node_reaction_results", { defaultSelect: "*,node:structural_nodes(node_number,node_code)", defaultOrder: "id.asc" });
export const elementForceResultsRepository = createRepository("element_force_results", { defaultSelect: "*,element:structural_elements(element_number,element_code)", defaultOrder: "id.asc" });
export const elementStressResultsRepository = createRepository("element_stress_results", { defaultSelect: "*,element:structural_elements(element_number,element_code)", defaultOrder: "id.asc" });
export const diagramPointsRepository = createRepository("internal_force_diagram_points", { defaultOrder: "station.asc" });
export const frameEndForcesRepository = createRepository("frame_2d_member_end_forces", { defaultSelect: "*,element:structural_elements(element_number,element_code)", defaultOrder: "id.asc" });
export const trussMemberResultsRepository = createRepository("truss_member_results", { defaultSelect: "*,element:structural_elements(element_number,element_code)", defaultOrder: "id.asc" });

const keys = makeKeys("results");

function byRunCase(repo, name) {
  return (runCaseId, { page, pageSize = 200 } = {}) =>
    useQuery({
      queryKey: keys.sub(runCaseId || "none", name, { page, pageSize }),
      queryFn: ({ signal }) => repo.list({ filters: { analysis_run_case_id: op.eq(runCaseId) }, page, pageSize, count: true, signal }),
      enabled: Boolean(runCaseId),
      placeholderData: (p) => p,
    });
}

export const useDisplacementResults = byRunCase(displacementResultsRepository, "displacement");
export const useReactionResults = byRunCase(reactionResultsRepository, "reaction");
export const useElementForceResults = byRunCase(elementForceResultsRepository, "element-force");
export const useElementStressResults = byRunCase(elementStressResultsRepository, "element-stress");
export const useFrameEndForces = byRunCase(frameEndForcesRepository, "frame-end-forces");
export const useTrussMemberResults = byRunCase(trussMemberResultsRepository, "truss-members");

export function useDiagramPoints(runCaseId, { elementId, diagramType } = {}) {
  const filters = { analysis_run_case_id: op.eq(runCaseId) };
  if (elementId) filters.structural_element_id = op.eq(elementId);
  if (diagramType) filters.diagram_type = op.eq(diagramType);
  return useQuery({
    queryKey: keys.sub(runCaseId || "none", "diagram", { elementId, diagramType }),
    queryFn: ({ signal }) => diagramPointsRepository.list({ filters, pageSize: 2000, signal }),
    enabled: Boolean(runCaseId),
  });
}
