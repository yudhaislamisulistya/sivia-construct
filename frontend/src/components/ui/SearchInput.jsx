import { useRef, useState } from "react";
import { Search, X } from "lucide-react";
import { cn } from "../../utils/cn.js";

/** Debounced search input. */
export function SearchInput({ value, onChange, placeholder = "Search…", delay = 300, className, autoFocus }) {
  const [local, setLocal] = useState(value ?? "");
  const [prevValue, setPrevValue] = useState(value);
  const timer = useRef(null);

  // Sync when the controlled value changes externally (React-sanctioned pattern).
  if (value !== prevValue) {
    setPrevValue(value);
    setLocal(value ?? "");
  }

  function update(v) {
    setLocal(v);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => onChange?.(v), delay);
  }

  return (
    <div className={cn("relative", className)} style={{ minWidth: 200 }}>
      <Search size={15} style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", color: "var(--text-subtle)", pointerEvents: "none" }} />
      <input
        className="input"
        style={{ paddingLeft: 32, paddingRight: local ? 30 : 12 }}
        value={local}
        placeholder={placeholder}
        autoFocus={autoFocus}
        onChange={(e) => update(e.target.value)}
      />
      {local ? (
        <button
          aria-label="Clear search"
          onClick={() => update("")}
          style={{ position: "absolute", right: 6, top: "50%", transform: "translateY(-50%)", color: "var(--text-subtle)", padding: 2 }}
        >
          <X size={14} />
        </button>
      ) : null}
    </div>
  );
}

export function FilterBar({ children, className }) {
  return <div className={cn("row gap-2 wrap", className)}>{children}</div>;
}
