"use client";

import { Tooltip as AriaTooltip, TooltipTrigger } from "react-aria-components/Tooltip";

import type { Copy } from "@/core/copy";
import type { ReactElement } from "react";
import type { HeldOpen } from "./useOpenUntilHidden";

/**
 * The name of an icon-only control, or why a locked act cannot run, at its end for the collapsed rail's entries, where
 * one above would cover the entry before it.
 */
export function Tooltip({
  label,
  placement = "top",
  isDisabled = false,
  held,
  children,
}: {
  label: Copy;
  placement?: "top" | "top start" | "top end" | "end";
  isDisabled?: boolean;
  /** The open state where a press opens it too, as a locked act's, so a press keeps it open. */
  held?: HeldOpen;
  children: ReactElement;
}) {
  return (
    <TooltipTrigger
      delay={500}
      isDisabled={isDisabled}
      shouldCloseOnPress={held === undefined}
      {...held}>
      {children}
      <AriaTooltip
        data-kit-focus
        placement={placement}
        // 4 px over a control; past a rail entry's end, 4 px beyond the rail's 12-px inset and its edge.
        offset={placement === "end" ? 16 : 4}
        className="w-max max-w-popover rounded-md border border-border bg-bg-overlay px-2 py-1 text-xs font-medium text-fg shadow-menu transition-opacity duration-(--motion-in) data-entering:opacity-0 data-exiting:opacity-0 data-exiting:duration-(--motion-out)">
        {label}
      </AriaTooltip>
    </TooltipTrigger>
  );
}
