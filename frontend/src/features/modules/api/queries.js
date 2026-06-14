import { useQuery } from "@tanstack/react-query";
import { createRepository, makeKeys } from "../../../lib/repository.js";
import { op } from "../../../lib/postgrest/filters.js";

export const modulesRepository = createRepository("engineering_modules", {
  defaultSelect:
    "*,category:module_categories(code,name),capabilities:engineering_module_capabilities(capability:module_capabilities(code,name))",
  defaultOrder: "display_order.asc",
});
export const moduleCategoriesRepository = createRepository("module_categories", { defaultOrder: "display_order.asc" });

const keys = makeKeys("modules");
const LONG = { staleTime: 10 * 60_000, gcTime: 30 * 60_000 };

export function useEngineeringModules() {
  return useQuery({
    queryKey: keys.list(),
    queryFn: ({ signal }) => modulesRepository.list({ filters: { is_active: op.eq(true) }, pageSize: 50, signal }),
    ...LONG,
  });
}

export function useEngineeringModule(code) {
  return useQuery({
    queryKey: keys.detail(code),
    queryFn: ({ signal }) => modulesRepository.getBy("code", code, { signal }),
    enabled: Boolean(code),
    ...LONG,
  });
}

export function useModuleCategories() {
  return useQuery({
    queryKey: keys.list("categories"),
    queryFn: ({ signal }) => moduleCategoriesRepository.list({ pageSize: 20, signal }),
    ...LONG,
  });
}

/** Flatten the nested capabilities embed to a simple array of {code,name}. */
export function moduleCapabilities(module) {
  return (module?.capabilities || []).map((c) => c.capability).filter(Boolean);
}
