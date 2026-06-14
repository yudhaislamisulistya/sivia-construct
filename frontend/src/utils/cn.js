import { clsx } from "clsx";

/** className composer. (Plain-CSS design system — no tailwind-merge needed.) */
export function cn(...args) {
  return clsx(...args);
}
