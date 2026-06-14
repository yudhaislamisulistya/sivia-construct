/**
 * Unit handling. Values are stored in the database according to its own
 * convention; conversion is centralised here using the `conversion_factor_to_si`
 * provided by the `unit_definitions` table — never scatter conversions in components.
 *
 * A "unit definition" is the shape of a `unit_definitions` row:
 *   { id, code, name, symbol, quantity_type, measurement_system, conversion_factor_to_si }
 */

/** Convert a value expressed in `unit` into SI base units. */
export function toSI(value, unit) {
  if (value === null || value === undefined || value === "") return value;
  const factor = Number(unit?.conversion_factor_to_si ?? 1);
  return Number(value) * factor;
}

/** Convert an SI value into `unit`. */
export function fromSI(value, unit) {
  if (value === null || value === undefined || value === "") return value;
  const factor = Number(unit?.conversion_factor_to_si ?? 1);
  if (factor === 0) return value;
  return Number(value) / factor;
}

/** Convert directly between two compatible units. */
export function convert(value, fromUnit, toUnit) {
  if (!areCompatible(fromUnit, toUnit)) {
    throw new Error(
      `Incompatible units: ${fromUnit?.quantity_type ?? "?"} → ${toUnit?.quantity_type ?? "?"}`,
    );
  }
  return fromSI(toSI(value, fromUnit), toUnit);
}

/** Two units are compatible when they measure the same quantity. */
export function areCompatible(a, b) {
  if (!a || !b) return false;
  return a.quantity_type === b.quantity_type;
}

export function unitLabel(unit, fallback = "") {
  return unit?.symbol || unit?.code || fallback;
}

/** Build a quick lookup map { code -> unit } from a list of unit_definitions rows. */
export function indexUnits(rows = []) {
  const byCode = new Map();
  const byId = new Map();
  for (const u of rows) {
    if (u?.code) byCode.set(u.code, u);
    if (u?.id) byId.set(u.id, u);
  }
  return { byCode, byId, list: rows };
}
