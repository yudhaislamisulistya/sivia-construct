import { Sun, Moon, Monitor } from "lucide-react";
import { useThemeStore } from "../../stores/themeStore.js";
import { Tooltip } from "../ui/Tooltip.jsx";

const OPTIONS = [
  { value: "light", icon: Sun, label: "Light" },
  { value: "dark", icon: Moon, label: "Dark" },
  { value: "system", icon: Monitor, label: "System" },
];

export function ThemeSwitcher() {
  const theme = useThemeStore((s) => s.theme);
  const setTheme = useThemeStore((s) => s.setTheme);

  return (
    <div
      className="row"
      role="radiogroup"
      aria-label="Theme"
      style={{ gap: 2, padding: 2, background: "var(--surface-2)", border: "1px solid var(--border)", borderRadius: "var(--radius-full)" }}
    >
      {OPTIONS.map((opt) => {
        const Active = opt.value === theme;
        const IconCmp = opt.icon;
        return (
          <Tooltip key={opt.value} content={opt.label}>
            <button
              role="radio"
              aria-checked={Active}
              aria-label={opt.label}
              onClick={() => setTheme(opt.value)}
              className="center"
              style={{
                width: 26, height: 26, borderRadius: "var(--radius-full)",
                background: Active ? "var(--accent)" : "transparent",
                color: Active ? "#fff" : "var(--text-muted)",
                transition: "background var(--transition-fast)",
              }}
            >
              <IconCmp size={14} />
            </button>
          </Tooltip>
        );
      })}
    </div>
  );
}
