import * as RTooltip from "@radix-ui/react-tooltip";

export function TooltipProvider({ children }) {
  return <RTooltip.Provider delayDuration={300} skipDelayDuration={120}>{children}</RTooltip.Provider>;
}

export function Tooltip({ content, side = "top", align = "center", children }) {
  if (!content) return children;
  return (
    <RTooltip.Root>
      <RTooltip.Trigger asChild>{children}</RTooltip.Trigger>
      <RTooltip.Portal>
        <RTooltip.Content className="tooltip-content" side={side} align={align} sideOffset={6}>
          {content}
          <RTooltip.Arrow className="tooltip-arrow" />
        </RTooltip.Content>
      </RTooltip.Portal>
    </RTooltip.Root>
  );
}
