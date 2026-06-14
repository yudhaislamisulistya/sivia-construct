import { format, formatDistanceToNow, parseISO, isValid } from "date-fns";

function toDate(value) {
  if (!value) return null;
  const d = typeof value === "string" ? parseISO(value) : new Date(value);
  return isValid(d) ? d : null;
}

export function formatDate(value, pattern = "dd MMM yyyy", fallback = "—") {
  const d = toDate(value);
  return d ? format(d, pattern) : fallback;
}

export function formatDateTime(value, fallback = "—") {
  const d = toDate(value);
  return d ? format(d, "dd MMM yyyy, HH:mm") : fallback;
}

export function formatRelative(value, fallback = "—") {
  const d = toDate(value);
  return d ? formatDistanceToNow(d, { addSuffix: true }) : fallback;
}

/** Duration between two ISO timestamps, e.g. "1m 23s". */
export function formatDuration(start, end, fallback = "—") {
  const s = toDate(start);
  const e = toDate(end);
  if (!s || !e) return fallback;
  let ms = e.getTime() - s.getTime();
  if (ms < 0) return fallback;
  const sec = Math.floor(ms / 1000);
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const sx = sec % 60;
  if (h) return `${h}h ${m}m`;
  if (m) return `${m}m ${sx}s`;
  return `${sx}s`;
}
