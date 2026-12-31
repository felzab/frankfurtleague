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
  return heading === null ? null : focusable(heading);
}

function focusable(part: HTMLElement): HTMLElement {
  if (!part.hasAttribute("tabindex")) part.tabIndex = -1;
  if (!part.hasAttribute("data-kit-focus")) part.setAttribute("data-kit-focus", "");
  return part;
}

const isDrawn = (element: Element) => element.getClientRects().length > 0;

/**
 * Hands the focus to the title of the page drawn, or to the part its address names, unless something in its `main` holds
 * it, since the next Tab after a link of the page left, or of the frame around both, would else pass the page by; Next
 * keeps the pages left in the document, hidden, and a browser can still name a hidden control as focused.
 */
export function focusArrivedTitle() {
  const drawn = (selector: string) => [...document.querySelectorAll<HTMLElement>(`main ${selector}`)].filter(isDrawn);
  // Among the parts drawn, since a page kept hidden can hold the same id, as two seasons' tables do.
  const arrived = drawn("[id]").find(({ id }) => id === location.hash.slice(1)) ?? drawn(`:is(${HEADING})`)[0];
  if (arrived === undefined) return;
  const focused = document.activeElement;
  if (focused !== null && isDrawn(focused) && arrived.closest("main")?.contains(focused) === true) return;
  // The page stands where the navigation scrolled it.
  focusable(arrived).focus({ preventScroll: true });
}

/**
 * An end replacing the form or the step whose press reached it, such as a one-shot form's done card, whose title takes
 * the focus as it arrives, since no control of the form stays to take it, as a saved form's do.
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
