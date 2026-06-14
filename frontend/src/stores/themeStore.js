import { create } from "zustand";

const STORAGE_KEY = "sivia.theme";
const THEMES = ["light", "dark", "system"];

function systemPrefersDark() {
  return typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches;
}

function resolve(theme) {
  if (theme === "system") return systemPrefersDark() ? "dark" : "light";
  return theme;
}

function apply(resolved) {
  if (typeof document !== "undefined") {
    document.documentElement.setAttribute("data-theme", resolved);
  }
}

function readStored() {
  if (typeof localStorage === "undefined") return "system";
  const v = localStorage.getItem(STORAGE_KEY);
  return THEMES.includes(v) ? v : "system";
}

const initialTheme = readStored();
const initialResolved = resolve(initialTheme);
apply(initialResolved);

export const useThemeStore = create((set, get) => ({
  theme: initialTheme,
  resolvedTheme: initialResolved,

  setTheme: (theme) => {
    if (!THEMES.includes(theme)) return;
    const resolved = resolve(theme);
    apply(resolved);
    try { localStorage.setItem(STORAGE_KEY, theme); } catch { /* ignore */ }
    set({ theme, resolvedTheme: resolved });
  },

  cycleTheme: () => {
    const order = ["light", "dark", "system"];
    const next = order[(order.indexOf(get().theme) + 1) % order.length];
    get().setTheme(next);
  },

  /** Re-resolve when the OS preference changes (only matters in `system` mode). */
  syncSystem: () => {
    if (get().theme !== "system") return;
    const resolved = resolve("system");
    apply(resolved);
    set({ resolvedTheme: resolved });
  },
}));

if (typeof window !== "undefined") {
  window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
    useThemeStore.getState().syncSystem();
  });
}
