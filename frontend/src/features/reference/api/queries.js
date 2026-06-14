import { useQuery } from "@tanstack/react-query";
import { createRepository, makeKeys } from "../../../lib/repository.js";
import { op } from "../../../lib/postgrest/filters.js";

const units = createRepository("unit_definitions", { defaultOrder: "quantity_type.asc" });
const standards = createRepository("engineering_standards", { defaultOrder: "code.asc" });
const materials = createRepository("materials", { defaultSelect: "*,category:material_categories(code,name)", defaultOrder: "code.asc" });
const sections = createRepository("section_profiles", { defaultSelect: "*,category:section_categories(code,name)", defaultOrder: "code.asc" });
const materialCategories = createRepository("material_categories", { defaultOrder: "name.asc" });
const sectionCategories = createRepository("section_categories", { defaultOrder: "name.asc" });

const keys = makeKeys("reference");
const LONG = { staleTime: 10 * 60_000, gcTime: 30 * 60_000 };

export function useUnits() {
  return useQuery({ queryKey: keys.list("units"), queryFn: ({ signal }) => units.list({ filters: { is_active: op.eq(true) }, pageSize: 200, signal }), ...LONG });
}
export function useStandards() {
  return useQuery({ queryKey: keys.list("standards"), queryFn: ({ signal }) => standards.list({ filters: { is_active: op.eq(true) }, pageSize: 200, signal }), ...LONG });
}
export function useMaterials({ systemOnly = true } = {}) {
  return useQuery({
    queryKey: keys.list(`materials-${systemOnly}`),
    queryFn: ({ signal }) => materials.list({ filters: systemOnly ? { is_system: op.eq(true) } : {}, pageSize: 200, signal }),
    ...LONG,
  });
}
export function useSectionProfiles({ systemOnly = true } = {}) {
  return useQuery({
    queryKey: keys.list(`sections-${systemOnly}`),
    queryFn: ({ signal }) => sections.list({ filters: systemOnly ? { is_system: op.eq(true) } : {}, pageSize: 200, signal }),
    ...LONG,
  });
}
export function useMaterialCategories() {
  return useQuery({ queryKey: keys.list("material-categories"), queryFn: ({ signal }) => materialCategories.list({ pageSize: 50, signal }), ...LONG });
}
export function useSectionCategories() {
  return useQuery({ queryKey: keys.list("section-categories"), queryFn: ({ signal }) => sectionCategories.list({ pageSize: 50, signal }), ...LONG });
}

export const referenceRepositories = { units, standards, materials, sections, materialCategories, sectionCategories };
