"use client";

import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef } from "react";

import { Modal, ModalOverlay } from "react-aria-components/Modal";
import { FocusScope, useFocusManager } from "react-aria/FocusScope";

import { tv } from "./tv";

import type { ReactNode } from "react";
import type { ModalOverlayProps } from "react-aria-components/Modal";

/** The dim behind a dialog, covering the whole page by the height React Aria's `ModalOverlay` measures for it. */
const dim = tv({
  base: "absolute top-0 left-0 z-50 h-(--page-height) w-full bg-scrim backdrop-blur-scrim transition-opacity duration-(--motion-in) data-entering:opacity-0 data-exiting:opacity-0 data-exiting:duration-(--motion-out)",
});

/**
 * The centred box every dialog shares, capped at the visible window so that a long form's act stays in reach, its
 * padding a variable so that a part running out to its edges takes back the same measure.
 */
const dialogBox = tv({
  base: "grid max-h-[calc(var(--visual-viewport-height)-2rem)] w-full gap-6 overflow-y-auto rounded-xl bg-bg-overlay p-(--dialog-padding) text-fg shadow-dialog [--dialog-padding:var(--spacing-6)]",
  variants: {
    width: {
      question: "max-w-question",
      form: "max-w-dialog",
    },
  },
});

/** Each enclosing `ActScope`'s move of the focus onto its first control, nearest first, doing nothing once it is gone. */
const ActScopes = createContext<ReadonlyArray<() => void>>([]);

/** An `ActScope`'s link in that chain, inside its `FocusScope`, whose focus manager only a descendant reads. */
function ActScopeLink({ children }: { children: ReactNode }) {
  const scope = useFocusManager();
  const outer = useContext(ActScopes);
  // Cleared as the part leaves, before a passive cleanup walks the chain, since a removed scope's walk throws.
  const isMounted = useRef(false);
  useLayoutEffect(() => {
    isMounted.current = true;
    return () => {
      isMounted.current = false;
    };
  }, []);
  const chain = useMemo(
    () => [
      () => {
        if (isMounted.current) scope?.focusFirst({ tabbable: true });
      },
      ...outer,
    ],
    [scope, outer],
  );
  return <ActScopes value={chain}>{children}</ActScopes>;
}

/**
 * A part whose first control React Aria's restore gives the focus once an act inside it removed the dialog's opener,
 * rather than the page's top; never left empty, since that walk reads the part's first element.
 */
export function ActScope({ children }: { children: ReactNode }) {
  return (
    <FocusScope>
      <ActScopeLink>{children}</ActScopeLink>
    </FocusScope>
  );
}

/**
 * Marks a touched act sent, so that a dialog its act removes with the opener hands the focus to the nearest `ActScope`
 * still holding a control, as React Aria's restore walks, since the dialog closed before the touch.
 */
export function useFocusAfterTouch() {
  const scopes = useContext(ActScopes);
  const done = useRef(false);
  useEffect(
    () => () => {
      if (!done.current) return;
      for (const focusFirst of scopes) {
        const focused = document.activeElement;
        if (focused !== null && focused !== document.body) return;
        focusFirst();
      }
    },
    [scopes],
  );
  return () => {
    done.current = true;
  };
}

/**
 * The overlay every dialog stands in, its wrapper as tall as the visible window, so that the box stays centred and
 * capped in the part of the screen a phone's open keyboard leaves.
 */
export function DialogOverlay({
  width,
  children,
  ...overlay
}: Pick<ModalOverlayProps, "isOpen" | "isDismissable" | "isKeyboardDismissDisabled" | "onOpenChange"> & {
  width: "question" | "form";
  /** The React Aria `Dialog` the box holds. */
  children: ReactNode;
}) {
  return (
    <ModalOverlay
      {...overlay}
      className={dim()}>
      <div className="sticky top-0 left-0 grid h-(--visual-viewport-height) w-full place-items-center p-4">
        <Modal
          data-kit-focus
          className={dialogBox({ width })}>
          {children}
        </Modal>
      </div>
    </ModalOverlay>
  );
}
