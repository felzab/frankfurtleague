"use client";

import { useEffect, useRef } from "react";

import { TAB_PARAM } from "./filterValue";
import { hoverLook } from "./hoverStyles";
import { tv } from "./tv";
import { NavigationLink, usePressed } from "./WholePage";

import type { Copy } from "@/core/copy";
import type { ReactNode } from "react";

/** The row's 1-px line is its background's bottom edge, so the chosen tab's 2-px mark, painted over it, covers it. */
const tabs = tv({
  slots: {
    // A grid item is as wide as its content unless told otherwise, so without `min-w-0` the row would widen the page
    // on a phone rather than scroll inside it.
    row: "flex min-w-0 gap-1 bg-[linear-gradient(var(--border),var(--border))] bg-size-[100%_1px] bg-bottom bg-no-repeat",
    tab: "flex h-8 shrink-0 items-center border-b-2 border-transparent px-3 text-sm font-medium whitespace-nowrap pointer-coarse:h-10",
  },
});

/**
 * Switching what a page shows by plain links, `?tab=<id>`, so Back, a reload and a shared link keep the view, since
 * React Aria's tabs replace the server's links on hydration and drop a press held across it (adobe/react-spectrum#8239).
 */
export function Tabs({
  label,
  selectedKey,
  tabs: entries,
  children,
}: {
  label: Copy;
  /** The tab the address names, or the one most likely wanted, chosen on the server. */
  selectedKey: string;
  tabs: ReadonlyArray<{ id: string; label: Copy }>;
  /** The chosen tab's content, alone: the other tabs' content never reaches the page. */
  children: ReactNode;
}) {
  const { row, tab } = tabs();
  const hrefOf = (id: string) => `?${new URLSearchParams({ [TAB_PARAM]: id }).toString()}`;
  const pressed = usePressed(entries.map((entry) => hrefOf(entry.id)));
  const chosen = entries.find((entry) => hrefOf(entry.id) === pressed)?.id ?? selectedKey;
  const scroller = useRef<HTMLUListElement>(null);
  // The row alone scrolls the chosen tab clear of the edges' fade, since `scrollIntoView` would scroll the page as well
  // wherever the row stands out of view, as on a reload scrolled down.
  useEffect(() => {
    const list = scroller.current;
    const shown = list?.querySelector('[aria-current="page"]');
    if (list === null || shown === null || shown === undefined) return;
    const box = list.getBoundingClientRect();
    const style = getComputedStyle(list);
    // `auto`, the property's initial value, is no padding.
    const start = box.left + (Number.parseFloat(style.scrollPaddingLeft) || 0);
    const end = box.right - (Number.parseFloat(style.scrollPaddingRight) || 0);
    const { left, right } = shown.getBoundingClientRect();
    const by = left < start ? left - start : right > end ? right - end : 0;
    if (by !== 0) list.scrollTo({ left: list.scrollLeft + by });
  }, [chosen]);
  return (
    <div className="grid gap-4">
      <nav
        aria-label={label}
        className="min-w-0">
        <ul
          ref={scroller}
          className={row({
            class:
              "scroll-px-8 [scrollbar-width:none] overflow-x-auto supports-[animation-timeline:scroll()]:[mask-image:linear-gradient(to_right,transparent,#000_var(--kit-fade-start),#000_calc(100%-var(--kit-fade-end)),transparent)] supports-[animation-timeline:scroll()]:[animation-fill-mode:both] supports-[animation-timeline:scroll()]:[animation-name:kit-scroll-fade] supports-[animation-timeline:scroll()]:[animation-timeline:scroll(self_inline)] supports-[animation-timeline:scroll()]:[animation-timing-function:linear]",
          })}>
          {entries.map((entry) => (
            <li
              key={entry.id}
              className="shrink-0">
              <NavigationLink
                href={hrefOf(entry.id)}
                aria-current={entry.id === chosen ? "page" : undefined}
                data-kit-focus="inset"
                className={tab({
                  class: `text-fg-muted transition-colors duration-(--motion-state) ${hoverLook({ host: "link", answer: "full" })} aria-[current=page]:border-brand aria-[current=page]:text-fg`,
                })}>
                {entry.label}
              </NavigationLink>
            </li>
          ))}
        </ul>
      </nav>
      {children}
    </div>
  );
}
