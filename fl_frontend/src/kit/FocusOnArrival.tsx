"use client";

import { useEffect, useRef } from "react";

import type { ReactNode } from "react";

/** A part's own title, which takes the focus where the part holds no control to take it. */
const HEADING = "h1, h2, h3, h4, h5, h6";

/**
 * A box's first title made ready for the focus, at `tabIndex` -1, which the keys never reach, and with the kit's
 * resting focus mark, so it shows no ring it never showed before; `null` where the box holds none.
 */
export function titleIn(box: HTMLElement): HTMLElement | null {
  const heading = box.querySelector<HTMLElement>(HEADING);
  if (heading === null) return null;
  if (!heading.hasAttribute("tabindex")) heading.tabIndex = -1;
  if (!heading.hasAttribute("data-kit-focus")) heading.setAttribute("data-kit-focus", "");
  return heading;
}

/**
 * An end replacing the form or the step whose press reached it, such as a one-shot form's done card, whose title takes
 * the focus as it arrives by the owner's decision: no control of the form stays to take it, as a saved form's do.
 */
export function FocusOnArrival({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  // Not a layout effect: a modal closing in the same commit lifts the `inert` it laid on the page only in its passive
  // cleanup, which React runs before this, and an inert title takes no focus.
  useEffect(() => {
    if (box.current !== null) titleIn(box.current)?.focus();
  }, []);
  return (
    <div
      ref={box}
      className="contents">
      {children}
    </div>
  );
}
