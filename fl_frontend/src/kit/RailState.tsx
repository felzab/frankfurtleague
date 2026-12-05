"use client";

import { useEffect, useState } from "react";

import { Focusable } from "react-aria-components/Focusable";

import { COPY } from "@/core/copy/shared";

import { Button } from "./Button";
import { RailContext, useRail } from "./railContext";
import { RAIL_ID } from "./railStyles";
import { Tooltip } from "./Tooltip";
import { tv } from "./tv";
import { useDesktop } from "./useDesktop";

import type { Copy } from "@/core/copy";
import type { ComponentProps, ReactNode } from "react";

/** The grid's columns follow the rail's width over the entrance's 200 ms, since a 100-ms change over 184 px jumps. */
const root = tv({
  base: "group min-h-dvh data-collapsed:[--rail-width:var(--rail-width-collapsed)] lg:grid lg:grid-cols-[var(--rail-width)_minmax(0,1fr)] lg:transition-[grid-template-columns] lg:duration-(--motion-in)",
});

/**
 * Holds whether the rail is collapsed, unstored so every load starts expanded; Ctrl+B or Cmd+B flips it from anywhere
 * on the page where the rail stands, so a phone keeps the browser's own Ctrl+B and no hidden rail folds unseen.
 */
export function RailRoot({ children }: { children: ReactNode }) {
  const [collapsed, setCollapsed] = useState(false);
  const isDesktop = useDesktop();

  useEffect(() => {
    if (!isDesktop) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "b" && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        setCollapsed((is) => !is);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isDesktop]);

  return (
    <RailContext value={{ collapsed, toggle: () => setCollapsed((is) => !is) }}>
      <div
        data-collapsed={collapsed || undefined}
        className={root()}>
        {children}
      </div>
    </RailContext>
  );
}

/** The strip's toggle folding the rail to its glyphs; its negative margins stand its glyph 16 px from the rail and the title. */
export function RailToggle() {
  const rail = useRail();
  if (rail === null) return null;
  return (
    <span className="-mr-2 -ml-6 max-lg:hidden">
      <Button
        icon="sidebar"
        label={rail.collapsed ? COPY.template.sidebar.expand : COPY.template.sidebar.collapse}
        aria-expanded={!rail.collapsed}
        aria-controls={RAIL_ID}
        onPress={rail.toggle}
      />
    </span>
  );
}

/**
 * A rail link's name beside it while the rail is collapsed, and only where the rail stands, since a window folded and
 * then narrowed keeps the collapsed state.
 */
export function RailTooltip({ label, children }: { label: Copy; children: ComponentProps<typeof Focusable>["children"] }) {
  const rail = useRail();
  const isDesktop = useDesktop();
  return (
    <Tooltip
      label={label}
      placement="end"
      isDisabled={!isDesktop || rail?.collapsed !== true}>
      <Focusable>{children}</Focusable>
    </Tooltip>
  );
}
