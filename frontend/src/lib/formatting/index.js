export * from "./numbers.js";
export * from "./dates.js";

/** Title-case a snake_case / kebab-case identifier for display. */
export function humanize(value, fallback = "—") {
  if (!value) return fallback;
  return String(value)
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

/** Truncate a string with an ellipsis. */
export function truncate(value, max = 48) {
  if (!value) return "";
  const s = String(value);
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

/** First letters of a name for avatars. */
export function initials(name, max = 2) {
  if (!name) return "?";
  return String(name)
    .trim()
    .split(/\s+/)
    .slice(0, max)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");
}
