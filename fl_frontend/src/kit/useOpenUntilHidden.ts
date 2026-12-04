import { useLayoutEffect, useRef, useState } from "react";

/** An overlay's open state as another control holds it, such as a combo box's create entry. */
export type HeldOpen = { isOpen: boolean; onOpenChange: (isOpen: boolean) => void };

/**
 * An overlay's open state, closed whenever Next hides the page it stands on in an `Activity`, since a menu or dialog
 * found open on the way back is stale.
 */
export function useOpenUntilHidden(held?: HeldOpen) {
  const [own, setOwn] = useState(false);
  const isOpen = held?.isOpen ?? own;
  const setOpen = held?.onOpenChange ?? setOwn;
  // The cleanup runs once, with the setter of the last render: a holder may pass a new one on every render.
  const close = useRef(setOpen);
  useLayoutEffect(() => {
    close.current = setOpen;
  });
  // Strict mode runs this cleanup once on mount in development, so a holder mounts its overlay closed and opens it.
  useLayoutEffect(() => () => close.current(false), []);
  return [isOpen, setOpen] as const;
}
