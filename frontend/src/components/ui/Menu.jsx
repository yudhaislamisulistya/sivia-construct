import * as RDropdown from "@radix-ui/react-dropdown-menu";
import { cn } from "../../utils/cn.js";

export function Menu({ trigger, children, align = "end", side = "bottom", className }) {
  return (
    <RDropdown.Root>
      <RDropdown.Trigger asChild>{trigger}</RDropdown.Trigger>
      <RDropdown.Portal>
        <RDropdown.Content className={cn("menu-content", className)} align={align} side={side} sideOffset={6}>
          {children}
        </RDropdown.Content>
      </RDropdown.Portal>
    </RDropdown.Root>
  );
}

export function MenuItem({ icon: IconCmp, danger, onSelect, disabled, children }) {
  return (
    <RDropdown.Item className={cn("menu-item", danger && "danger")} onSelect={onSelect} disabled={disabled}>
      {IconCmp ? <IconCmp /> : null}
      {children}
    </RDropdown.Item>
  );
}

export function MenuLabel({ children }) {
  return <RDropdown.Label className="menu-label">{children}</RDropdown.Label>;
}

export function MenuSeparator() {
  return <RDropdown.Separator className="menu-separator" />;
}
