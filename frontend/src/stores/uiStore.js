import { create } from "zustand";

const KEY = "sivia.ui.sidebar";
function readCollapsed() {
  try { return localStorage.getItem(KEY) === "1"; } catch { return false; }
}

export const useUiStore = create((set, get) => ({
  sidebarCollapsed: readCollapsed(),
  mobileNavOpen: false,
  commandOpen: false,

  toggleSidebar: () => {
    const next = !get().sidebarCollapsed;
    try { localStorage.setItem(KEY, next ? "1" : "0"); } catch { /* ignore */ }
    set({ sidebarCollapsed: next });
  },
  openMobileNav: () => set({ mobileNavOpen: true }),
  closeMobileNav: () => set({ mobileNavOpen: false }),
  setCommandOpen: (open) => set({ commandOpen: open }),
  toggleCommand: () => set((s) => ({ commandOpen: !s.commandOpen })),
}));
