"use client";

import { createContext, useContext, useLayoutEffect, useMemo, useRef, useState } from "react";

import type { ReactNode } from "react";

/** What leaving would lose: the editor's count of unsaved changes, and how to drop them. */
type LeaveGuard = { count: number; discard: () => void };

/** The question a way out raised while a guard held. */
type Asked = { guard: LeaveGuard; leave: () => void };

type Held = {
  guard: LeaveGuard | null;
  setGuard: (guard: LeaveGuard | null) => void;
  asked: Asked | null;
  setAsked: (asked: Asked | null) => void;
};

const GuardContext = createContext<Held | null>(null);

/** Carries an editor's unsaved changes up to its frame, whose ways out a layout renders and the page cannot reach otherwise. */
export function LeaveGuardProvider({ children }: { children: ReactNode }) {
  const [guard, setGuard] = useState<LeaveGuard | null>(null);
  const [asked, setAsked] = useState<Asked | null>(null);
  const value = useMemo(() => ({ guard, setGuard, asked, setAsked }), [guard, asked]);
  return <GuardContext value={value}>{children}</GuardContext>;
}

/**
 * How a way out asks before it leaves: `null` where leaving loses nothing, so the way out goes at once; else a call
 * raising the frame's question, which takes `leave` only once the person discards the changes.
 */
export function useAskToLeave(): ((leave: () => void) => void) | null {
  const held = useContext(GuardContext);
  if (held?.guard == null) return null;
  const { guard, setAsked } = held;
  return (leave) => setAsked({ guard, leave });
}

/** The question a way out raised, for the frame drawing it: `null` while none stands. */
export function useAsked(): (Asked & { close: () => void }) | null {
  const held = useContext(GuardContext);
  if (held?.asked == null) return null;
  const { asked, setAsked } = held;
  return { ...asked, close: () => setAsked(null) };
}

/**
 * Holds the way out while `count` changes are unsaved, letting go when Next's `Activity` hides the page so the frame never asks
 * for one no longer shown; the browser's own back asks nothing, and the draft it leaves lasts only while Next keeps the page.
 */
export function useHoldLeave(count: number, discard: () => void) {
  const setGuard = useContext(GuardContext)?.setGuard;
  // The latest discard, read only when the person confirms, so a new closure does not re-register.
  const latest = useRef(discard);
  useLayoutEffect(() => {
    latest.current = discard;
  });

  useLayoutEffect(() => {
    if (setGuard === undefined || count === 0) return undefined;
    setGuard({ count, discard: () => latest.current() });
    return () => setGuard(null);
  }, [setGuard, count]);
}
