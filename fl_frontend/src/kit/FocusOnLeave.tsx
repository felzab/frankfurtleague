"use client";

import { useEffect, useRef } from "react";

import type { ReactNode } from "react";

/** An end's own title, which takes the focus as the end arrives. */
const HEADING = "h1, h2, h3, h4, h5, h6";

/**
 * Gives a title the focus: at `tabIndex` -1, which the keys never reach, and with the kit's resting focus mark, so it
 * shows no ring it never showed before (`app/focus.css`).
 */
function focusTitle(heading: HTMLElement) {
  if (!heading.hasAttribute("tabindex")) heading.tabIndex = -1;
  if (!heading.hasAttribute("data-kit-focus")) heading.setAttribute("data-kit-focus", "");
  heading.focus();
}

/**
 * An end taking the place of the form or the step whose press reached it, such as a one-shot form's done card: its
 * title takes the focus as it arrives, so a screen reader says the outcome rather than nothing from the page's body.
 */
export function FocusOnArrival({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  // Not a layout effect: a modal closing in the same commit lifts the `inert` it laid on the page only in its passive
  // cleanup (`useModalOverlay`), which React runs before this, and an inert title takes no focus.
  useEffect(() => {
    const title = box.current?.querySelector<HTMLElement>(HEADING);
    if (title !== null && title !== undefined) focusTitle(title);
  }, []);
  return (
    <div
      ref={box}
      className="contents">
      {children}
    </div>
  );
}
