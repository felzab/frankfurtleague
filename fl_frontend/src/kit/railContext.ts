"use client";

import { createContext, useContext } from "react";

/** Whether the rail stands collapsed to its glyphs, and the toggle flipping it. */
export const RailContext = createContext<{ collapsed: boolean; toggle: () => void } | null>(null);

/** The rail's state, `null` outside a rail frame. */
export function useRail() {
  return useContext(RailContext);
}

/** Whether the rail stands collapsed, for a rail part whose menu then opens beside the rail; `false` outside a rail frame. */
export function useRailCollapsed() {
  return useRail()?.collapsed === true;
}
