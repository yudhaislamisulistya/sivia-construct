import { useEffect, useMemo, useRef, useState } from "react";
import * as RDialog from "@radix-ui/react-dialog";
import { useNavigate } from "react-router-dom";
import { Search, CornerDownLeft } from "lucide-react";
import { useUiStore } from "../../stores/uiStore.js";
import { useThemeStore } from "../../stores/themeStore.js";
import { routes } from "../../config/routes.js";
import { MODULE_META, MODULE_GROUPS } from "../../config/modules.js";
import { MODULE_LABELS } from "../../config/navigation.js";
import { Icon } from "../ui/Icon.jsx";

function buildCommands(navigate, cycleTheme) {
  const cmds = [
    { id: "dashboard", label: "Go to Dashboard", icon: "LayoutDashboard", group: "Navigate", run: () => navigate(routes.dashboard) },
    { id: "projects", label: "Browse Projects", icon: "FolderKanban", group: "Navigate", run: () => navigate(routes.projects) },
    { id: "new-project", label: "Create New Project", icon: "Plus", group: "Actions", run: () => navigate(routes.projectNew) },
    { id: "modules", label: "Engineering Module Catalog", icon: "Boxes", group: "Navigate", run: () => navigate(routes.modules) },
    { id: "reports", label: "Reports", icon: "FileText", group: "Navigate", run: () => navigate(routes.projects) },
    { id: "settings", label: "Settings", icon: "Settings", group: "Navigate", run: () => navigate(routes.settings) },
    { id: "connection", label: "Connection Settings", icon: "Wifi", group: "Navigate", run: () => navigate(routes.settingsConnection) },
    { id: "theme", label: "Toggle Theme", icon: "Sun", group: "Actions", run: () => cycleTheme() },
  ];
  for (const [code, meta] of Object.entries(MODULE_META)) {
    cmds.push({
      id: `mod-${meta.slug}`,
      label: `Open ${MODULE_LABELS[code] || code}`,
      icon: "Boxes",
      group: MODULE_GROUPS[meta.group]?.label || "Modules",
      run: () => navigate(routes.module(meta.slug)),
    });
  }
  return cmds;
}

export function CommandPalette() {
  const open = useUiStore((s) => s.commandOpen);
  const setOpen = useUiStore((s) => s.setCommandOpen);
  const navigate = useNavigate();
  const cycleTheme = useThemeStore((s) => s.cycleTheme);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [syncKey, setSyncKey] = useState("");
  const listRef = useRef(null);

  // Reset the highlighted row when the query or open state changes (no effect needed).
  const resetKey = `${query}|${open}`;
  if (resetKey !== syncKey) {
    setSyncKey(resetKey);
    setActive(0);
  }

  const commands = useMemo(() => buildCommands(navigate, cycleTheme), [navigate, cycleTheme]);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return commands;
    return commands.filter((c) => c.label.toLowerCase().includes(q) || c.group.toLowerCase().includes(q));
  }, [commands, query]);

  useEffect(() => {
    function onKey(e) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen(!open);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, setOpen]);

  function runActive(idx = active) {
    const cmd = filtered[idx];
    if (cmd) { setOpen(false); setQuery(""); cmd.run(); }
  }

  // group for display
  const groups = useMemo(() => {
    const m = new Map();
    filtered.forEach((c, i) => {
      if (!m.has(c.group)) m.set(c.group, []);
      m.get(c.group).push({ ...c, index: i });
    });
    return [...m.entries()];
  }, [filtered]);

  return (
    <RDialog.Root open={open} onOpenChange={setOpen}>
      <RDialog.Portal>
        <RDialog.Overlay className="dialog-overlay" />
        <RDialog.Content
          className="dialog"
          style={{ top: "12%", transform: "translate(-50%, 0)", width: "min(620px, calc(100vw - 32px))", padding: 0 }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(a + 1, filtered.length - 1)); }
            else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
            else if (e.key === "Enter") { e.preventDefault(); runActive(); }
          }}
        >
          <RDialog.Title className="sr-only">Command palette</RDialog.Title>
          <div className="row gap-2" style={{ padding: "12px 16px", borderBottom: "1px solid var(--border)" }}>
            <Search size={17} className="text-subtle" />
            <input
              autoFocus
              className="grow"
              placeholder="Type a command or search…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              style={{ background: "transparent", border: "none", outline: "none", fontSize: "var(--text-md)" }}
            />
            <span className="kbd">ESC</span>
          </div>
          <div ref={listRef} style={{ maxHeight: 360, overflowY: "auto", padding: 6 }}>
            {filtered.length === 0 ? (
              <div className="center text-sm text-muted" style={{ padding: 28 }}>No commands found.</div>
            ) : (
              groups.map(([group, items]) => (
                <div key={group}>
                  <div className="menu-label">{group}</div>
                  {items.map((c) => (
                    <button
                      key={c.id}
                      className="menu-item"
                      style={{ width: "100%", background: c.index === active ? "var(--surface-hover)" : undefined }}
                      onMouseEnter={() => setActive(c.index)}
                      onClick={() => runActive(c.index)}
                    >
                      <Icon name={c.icon} size={15} />
                      <span className="grow" style={{ textAlign: "left" }}>{c.label}</span>
                      {c.index === active ? <CornerDownLeft size={13} className="text-subtle" /> : null}
                    </button>
                  ))}
                </div>
              ))
            )}
          </div>
        </RDialog.Content>
      </RDialog.Portal>
    </RDialog.Root>
  );
}
