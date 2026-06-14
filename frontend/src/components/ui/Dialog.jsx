import * as RDialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { cn } from "../../utils/cn.js";
import { Button } from "./Button.jsx";
import { IconButton } from "./Button.jsx";

/**
 * Modal dialog. Controlled via `open` / `onOpenChange`.
 */
export function Dialog({ open, onOpenChange, title, description, size, footer, children, className }) {
  return (
    <RDialog.Root open={open} onOpenChange={onOpenChange}>
      <RDialog.Portal>
        <RDialog.Overlay className="dialog-overlay" />
        <RDialog.Content className={cn("dialog", size === "lg" && "dialog-size-lg", size === "xl" && "dialog-size-xl", className)}>
          <div className="dialog-header">
            <div style={{ minWidth: 0 }}>
              <RDialog.Title className="dialog-title">{title}</RDialog.Title>
              {description ? <RDialog.Description className="dialog-desc">{description}</RDialog.Description> : null}
            </div>
            <RDialog.Close asChild>
              <IconButton label="Close" size="sm"><X size={16} /></IconButton>
            </RDialog.Close>
          </div>
          <div className="dialog-body">{children}</div>
          {footer ? <div className="dialog-footer">{footer}</div> : null}
        </RDialog.Content>
      </RDialog.Portal>
    </RDialog.Root>
  );
}

/** Confirmation dialog with explicit consequence text. */
export function ConfirmDialog({
  open, onOpenChange, title = "Are you sure?", description, confirmLabel = "Confirm",
  cancelLabel = "Cancel", danger = false, loading = false, onConfirm,
}) {
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      description={description}
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange?.(false)} disabled={loading}>{cancelLabel}</Button>
          <Button variant={danger ? "danger" : "primary"} loading={loading} onClick={onConfirm}>{confirmLabel}</Button>
        </>
      }
    />
  );
}

/** Right-side drawer. */
export function Drawer({ open, onOpenChange, title, description, wide = false, footer, children }) {
  return (
    <RDialog.Root open={open} onOpenChange={onOpenChange}>
      <RDialog.Portal>
        <RDialog.Overlay className="dialog-overlay" />
        <RDialog.Content className={cn("drawer", wide && "drawer-wide")}>
          <div className="dialog-header">
            <div style={{ minWidth: 0 }}>
              <RDialog.Title className="dialog-title" style={{ fontSize: "var(--text-md)" }}>{title}</RDialog.Title>
              {description ? <RDialog.Description className="dialog-desc">{description}</RDialog.Description> : null}
            </div>
            <RDialog.Close asChild>
              <IconButton label="Close" size="sm"><X size={16} /></IconButton>
            </RDialog.Close>
          </div>
          <div className="dialog-body grow">{children}</div>
          {footer ? <div className="dialog-footer">{footer}</div> : null}
        </RDialog.Content>
      </RDialog.Portal>
    </RDialog.Root>
  );
}
