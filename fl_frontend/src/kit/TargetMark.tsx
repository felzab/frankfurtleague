"use client";

import { useEffect } from "react";

/** The element the fragment names, found as the browser finds it: by the fragment as written, then decoded. */
function indicated(fragment: string): HTMLElement | null {
  if (fragment === "") return null;
  const asWritten = document.getElementById(fragment);
  if (asWritten !== null) return asWritten;
  try {
    return document.getElementById(decodeURIComponent(fragment));
  } catch {
    // A malformed escape, typed into the address, names nothing.
    return null;
  }
}

/**
 * Marks the place the fragment names for the `kit-target` rule, since the browser sets `:target` on a load and on Back
 * and Forward but never on the entry a client navigation pushes.
 */
export function TargetMark() {
  useEffect(() => {
    const target = indicated(window.location.hash.slice(1));
    if (target === null) return;
    target.setAttribute("data-kit-target", "");
    return () => {
      target.removeAttribute("data-kit-target");
    };
  }, []);
  return null;
}
