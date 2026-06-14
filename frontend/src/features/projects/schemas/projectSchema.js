import { z } from "zod";
import { projectCode, requiredText, latitude, longitude, elevation } from "../../../lib/validation/common.js";

const optionalUuid = z.string().uuid().optional().or(z.literal("")).transform((v) => v || undefined);

export const PROJECT_TYPES = [
  { value: "structural_analysis", label: "Structural Analysis" },
  { value: "bridge", label: "Bridge" },
  { value: "reinforced_concrete", label: "Reinforced Concrete" },
  { value: "steel_component", label: "Steel Component" },
  { value: "warehouse", label: "Warehouse" },
  { value: "integrated_bim", label: "Integrated BIM" },
  { value: "other", label: "Other" },
];

export const projectSchema = z.object({
  organization_id: z.string().uuid("Select an organization"),
  project_code: projectCode,
  name: requiredText("Project name"),
  project_type: z.enum(["structural_analysis", "bridge", "reinforced_concrete", "steel_component", "warehouse", "integrated_bim", "other"]),
  description: z.string().trim().optional().or(z.literal("")),
  client_name: z.string().trim().optional().or(z.literal("")),
  default_standard_id: optionalUuid,
  default_length_unit_id: optionalUuid,
  default_force_unit_id: optionalUuid,
  latitude,
  longitude,
  elevation,
});

/** Strip empty optionals before sending to PostgREST. */
export function toProjectPayload(values) {
  const payload = {};
  for (const [k, v] of Object.entries(values)) {
    if (v === "" || v === undefined || v === null) continue;
    payload[k] = v;
  }
  return payload;
}
