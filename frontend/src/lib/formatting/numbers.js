/**
 * Engineering number formatting utilities.
 * Default locale id-ID; engineering tables may keep "." for technical consistency.
 */

const DEFAULT_LOCALE = "id-ID";

function isNil(v) {
  return v === null || v === undefined || (typeof v === "number" && Number.isNaN(v));
}

/**
 * Format a number with fixed decimals and optional grouping.
 * @param {number} value
 * @param {object} [opts]
 */
export function formatEngineeringNumber(value, opts = {}) {
  const {
    decimals = 3,
    locale = DEFAULT_LOCALE,
    grouping = true,
    fallback = "—",
    useScientificThreshold = 1e6,
    useScientificSmall = 1e-4,
  } = opts;
  if (isNil(value)) return fallback;
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;

  const abs = Math.abs(num);
  if (abs !== 0 && (abs >= useScientificThreshold || abs < useScientificSmall)) {
    return formatScientific(num, { decimals: Math.min(decimals, 4) });
  }
  return new Intl.NumberFormat(locale, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
    useGrouping: grouping,
  }).format(num);
}

/** Scientific notation, e.g. 1.234e+05. */
export function formatScientific(value, { decimals = 3, fallback = "—" } = {}) {
  if (isNil(value)) return fallback;
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  if (num === 0) return (0).toFixed(decimals);
  return num.toExponential(decimals);
}

function withUnit(formatted, unit) {
  return unit ? `${formatted} ${unit}` : formatted;
}

export function formatForce(value, { unit = "kN", decimals = 2, ...rest } = {}) {
  return withUnit(formatEngineeringNumber(value, { decimals, ...rest }), unit);
}
export function formatMoment(value, { unit = "kN·m", decimals = 2, ...rest } = {}) {
  return withUnit(formatEngineeringNumber(value, { decimals, ...rest }), unit);
}
export function formatLength(value, { unit = "m", decimals = 3, ...rest } = {}) {
  return withUnit(formatEngineeringNumber(value, { decimals, ...rest }), unit);
}
export function formatStress(value, { unit = "MPa", decimals = 2, ...rest } = {}) {
  return withUnit(formatEngineeringNumber(value, { decimals, ...rest }), unit);
}
export function formatDisplacement(value, { unit = "mm", decimals = 3, ...rest } = {}) {
  return withUnit(formatEngineeringNumber(value, { decimals, ...rest }), unit);
}

/** Ratio (e.g. D/C) — 3 decimals, no unit. */
export function formatRatio(value, { decimals = 3, fallback = "—" } = {}) {
  return formatEngineeringNumber(value, { decimals, grouping: false, fallback });
}

/** Percentage. Input is already a percent value (0..100) unless `fromFraction`. */
export function formatPercentage(value, { decimals = 1, fromFraction = false, fallback = "—" } = {}) {
  if (isNil(value)) return fallback;
  const v = fromFraction ? Number(value) * 100 : Number(value);
  return `${formatEngineeringNumber(v, { decimals, grouping: false, fallback })}%`;
}

/** Integer with grouping. */
export function formatInteger(value, { locale = DEFAULT_LOCALE, fallback = "—" } = {}) {
  if (isNil(value)) return fallback;
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(Number(value));
}

/** Compact (1.2k, 3.4M) for dashboard metrics. */
export function formatCompact(value, { locale = DEFAULT_LOCALE, fallback = "—" } = {}) {
  if (isNil(value)) return fallback;
  return new Intl.NumberFormat(locale, { notation: "compact", maximumFractionDigits: 1 }).format(Number(value));
}
