import { forwardRef } from "react";
import { AlertCircle } from "lucide-react";
import { cn } from "../../utils/cn.js";

/** Field wrapper with label, hint, and error. */
export function Field({ label, hint, error, required, htmlFor, className, children }) {
  return (
    <div className={cn("field", className)}>
      {label ? (
        <label className="field-label" htmlFor={htmlFor}>
          {label}
          {required ? <span style={{ color: "var(--color-danger)" }}> *</span> : null}
        </label>
      ) : null}
      {children}
      {error ? (
        <span className="field-error" role="alert">
          <AlertCircle size={12} /> {error}
        </span>
      ) : hint ? (
        <span className="field-hint">{hint}</span>
      ) : null}
    </div>
  );
}

export const Input = forwardRef(function Input({ className, invalid, ...props }, ref) {
  return <input ref={ref} className={cn("input", invalid && "input-error", className)} {...props} />;
});

export const Textarea = forwardRef(function Textarea({ className, invalid, ...props }, ref) {
  return <textarea ref={ref} className={cn("textarea", invalid && "input-error", className)} {...props} />;
});

export const Select = forwardRef(function Select({ className, invalid, children, ...props }, ref) {
  return (
    <select ref={ref} className={cn("select", invalid && "input-error", className)} {...props}>
      {children}
    </select>
  );
});

/** Numeric input that preserves precision and never coerces empty→0. */
export const NumericInput = forwardRef(function NumericInput(
  { className, invalid, unit, value, onChange, ...props },
  ref,
) {
  const inner = (
    <input
      ref={ref}
      type="text"
      inputMode="decimal"
      autoComplete="off"
      className={cn("input", "input-mono", invalid && "input-error", className)}
      value={value ?? ""}
      onChange={(e) => {
        const v = e.target.value;
        // allow digits, sign, decimal point, scientific notation
        if (v === "" || /^-?\d*\.?\d*(e-?\d*)?$/i.test(v)) onChange?.(v);
      }}
      style={{ textAlign: "right" }}
      {...props}
    />
  );
  if (!unit) return inner;
  return (
    <span className="input-affix">
      {inner}
      <span className="affix">{unit}</span>
    </span>
  );
});
