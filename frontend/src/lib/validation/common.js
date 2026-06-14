/**
 * Reusable Zod schemas for engineering forms (Zod v4 compatible — version-safe API).
 */
import { z } from "zod";

const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

export const uuid = z.string().regex(UUID_RE, "Invalid identifier");
export const uuidOptional = z.string().regex(UUID_RE, "Invalid identifier").optional().nullable().or(z.literal(""));

export const requiredText = (label = "This field") =>
  z.string().trim().min(1, `${label} is required`);

export const optionalText = z.string().trim().optional().or(z.literal(""));

/**
 * Numeric input field that does NOT coerce empty → 0 and preserves precision.
 * Empty string becomes undefined (rejected unless `optional`).
 */
export const numberField = (opts = {}) => {
  const { min, max, label = "Value", integer = false, optional = false } = opts;
  return z.preprocess(
    (v) => {
      if (v === "" || v === null || v === undefined) return undefined;
      if (typeof v === "number") return v;
      const n = Number(v);
      return Number.isNaN(n) ? v : n; // keep non-numeric so the type check fails clearly
    },
    (() => {
      let s = z.number({ message: `${label} must be a number` });
      if (integer) s = s.int(`${label} must be a whole number`);
      if (min !== undefined) s = s.min(min, `${label} must be ≥ ${min}`);
      if (max !== undefined) s = s.max(max, `${label} must be ≤ ${max}`);
      return optional ? s.optional() : s;
    })(),
  );
};

export const positiveNumber = (label = "Value") => numberField({ min: 1e-9, label });
export const nonNegativeNumber = (label = "Value") => numberField({ min: 0, label });
export const percentage = (label = "Percentage") => numberField({ min: 0, max: 100, label });
export const latitude = numberField({ min: -90, max: 90, label: "Latitude", optional: true });
export const longitude = numberField({ min: -180, max: 180, label: "Longitude", optional: true });
export const elevation = numberField({ label: "Elevation", optional: true });
export const revisionNumber = numberField({ min: 1, integer: true, label: "Revision number" });
export const loadFactor = numberField({ label: "Load factor" });
export const coordinate = numberField({ label: "Coordinate" });

export const projectCode = z
  .string()
  .trim()
  .min(2, "Project code is too short")
  .max(40, "Project code is too long")
  .regex(/^[A-Za-z0-9][A-Za-z0-9\-_./]*$/, "Use letters, digits and - _ . / only");

export { z };
