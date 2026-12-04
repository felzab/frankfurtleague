"use client";

import { useSyncExternalStore } from "react";

/**
 * The rail's breakpoint, `lg`, read from its token on the root as Tailwind's guide reads a theme variable in
 * script: from it the rail stands, below it the phone's bars and sheets.
 */
const desktop = () => window.matchMedia(`(min-width: ${getComputedStyle(document.documentElement).getPropertyValue("--breakpoint-lg")})`);

function subscribe(onChange: () => void) {
  const query = desktop();
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

/**
 * Whether the rail stands, for the parts acting on it in script; the server answers desktop, which none shows before
 * the browser's answer replaces it, since each acts only on a press, a key, a hover or a focus.
 */
export function useDesktop() {
  return useSyncExternalStore(
    subscribe,
    () => desktop().matches,
    () => true,
  );
}
