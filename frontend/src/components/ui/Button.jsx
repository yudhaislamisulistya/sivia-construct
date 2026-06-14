import { forwardRef } from "react";
import { Loader2 } from "lucide-react";
import { cn } from "../../utils/cn.js";

const VARIANTS = {
  primary: "btn-primary",
  default: "",
  subtle: "btn-subtle",
  ghost: "btn-ghost",
  danger: "btn-danger",
};
const SIZES = { sm: "btn-sm", md: "", lg: "btn-lg" };

export const Button = forwardRef(function Button(
  { variant = "default", size = "md", loading = false, icon: IconCmp, iconRight, className, children, disabled, ...props },
  ref,
) {
  return (
    <button
      ref={ref}
      className={cn("btn", VARIANTS[variant], SIZES[size], className)}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...props}
    >
      {loading ? <Loader2 className="spin" size={15} style={{ animation: "spin 0.7s linear infinite" }} /> : IconCmp ? <IconCmp /> : null}
      {children}
      {iconRight ? iconRight : null}
    </button>
  );
});

export const IconButton = forwardRef(function IconButton(
  { variant = "ghost", size = "md", label, className, children, ...props },
  ref,
) {
  return (
    <button
      ref={ref}
      className={cn("btn", "btn-icon", VARIANTS[variant], SIZES[size], className)}
      aria-label={label}
      title={label}
      {...props}
    >
      {children}
    </button>
  );
});
