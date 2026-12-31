"use client";

import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef } from "react";

import { Modal, ModalOverlay } from "react-aria-components/Modal";
import { FocusScope, useFocusManager } from "react-aria/FocusScope";

import { titleIn } from "./FocusOnArrival";
import { tv } from "./tv";

import type { ReactNode, RefObject } from "react";
import type { ModalOverlayProps } from "react-aria-components/Modal";

/** The dim behind a dialog, covering the whole page by the height React Aria's `ModalOverlay` measures for it. */
const dim = tv({
  base: "absolute top-0 left-0 z-50 h-(--page-height) w-full bg-scrim backdrop-blur-scrim transition-opacity duration-(--motion-in) data-entering:opacity-0 data-exiting:opacity-0 data-exiting:duration-(--motion-out)",
});

/**
 * The centred box a question and a form share, capped at the visible window so that a long form's act stays in reach, its
 * padding a variable so that a part running out to its edges takes back the same measure.
 */
const centredBox = tv({
  // The scroll padding keeps the label over a faulted box in sight and the page behind in place as a browser jumps to it.
  base: "grid max-h-[calc(var(--visual-viewport-height)-2rem)] w-full scroll-pt-16 gap-6 overflow-y-auto rounded-xl bg-bg-overlay p-(--dialog-padding) enlarged-words text-fg shadow-dialog [--dialog-padding:var(--spacing-6)] @max-[17rem]:[--dialog-padding:var(--spacing-4)]",
});

const dialogBox = tv({
  slots: {
    window: "@container sticky top-0 left-0 grid h-(--visual-viewport-height) w-full place-items-center",
    box: "",
  },
  variants: {
    width: {
      question: { window: "p-4", box: centredBox({ class: "max-w-question" }) },
      form: { window: "p-4", box: centredBox({ class: "max-w-dialog" }) },
      screen: { window: "grid-cols-1 grid-rows-1", box: "size-full min-h-0" },
    },
  },
});

/** An enclosing `ActScope`'s hold on the focus, which does nothing once the scope is gone. */
type ScopeLink = {
  /** Moves the focus onto the scope's first control. */
  focusFirst: () => void;
  /** The part's title made ready for the focus, where the part names a box holding one. */
  title: () => HTMLElement | null;
};

/** Each enclosing `ActScope`'s link, nearest first. */
const ActScopes = createContext<ReadonlyArray<ScopeLink>>([]);

/** The nearest standing scope's title, which takes the focus where no scope around a removed opener holds a control. */
function nearestTitle(scopes: ReadonlyArray<ScopeLink>) {
  for (const scope of scopes) {
    const title = scope.title();
    if (title !== null) return title;
  }
  return null;
}

/** An `ActScope`'s link in that chain, inside its `FocusScope`, whose focus manager only a descendant reads. */
function ActScopeLink({ box, children }: { box: RefObject<HTMLElement | null> | undefined; children: ReactNode }) {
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
      {
        focusFirst: () => {
          if (isMounted.current) scope?.focusFirst({ tabbable: true });
        },
        title: () => {
          if (box === undefined || !isMounted.current || box.current === null) return null;
          return titleIn(box.current);
        },
      },
      ...outer,
    ],
    [scope, outer, box],
  );
  return <ActScopes value={chain}>{children}</ActScopes>;
}

/**
 * A part whose first control React Aria's restore gives the focus once an act inside it removed the dialog's opener,
 * rather than the page's top; never left empty, since that walk reads the part's first element.
 */
export function ActScope({
  box,
  children,
}: {
  /** The part's own box, whose title takes the focus where the act leaves no control in this scope or around it. */
  box?: RefObject<HTMLElement | null>;
  children: ReactNode;
}) {
  return (
    <FocusScope>
      <ActScopeLink box={box}>{children}</ActScopeLink>
    </FocusScope>
  );
}

/**
 * Marks a touched act sent, so that a dialog its act removes with the opener hands the focus on as React Aria's restore
 * does, since the dialog closed before the touch: to the nearest `ActScope` holding a control, else to the nearest title.
 */
export function useFocusAfterTouch() {
  const scopes = useContext(ActScopes);
  const done = useRef(false);
  useEffect(
    () => () => {
      if (!done.current) return;
      const isLost = () => document.activeElement === null || document.activeElement === document.body;
      for (const { focusFirst } of scopes) {
        if (!isLost()) return;
        focusFirst();
      }
      if (isLost()) nearestTitle(scopes)?.focus();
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
  width: "question" | "form" | "screen";
  /** The React Aria `Dialog` the box holds. */
  children: ReactNode;
}) {
  const scopes = useContext(ActScopes);
  const slots = dialogBox({ width });
  return (
    <ModalOverlay
      {...overlay}
      // React Aria's restore walks the scopes for a control first, and finds none where the act left the part only its
      // title.
      restoreFocus={({ defaultTarget }) => defaultTarget ?? nearestTitle(scopes)}
      className={dim()}>
      <div className={slots.window()}>
        <Modal
          data-kit-focus
          className={slots.box()}>
          {children}
        </Modal>
      </div>
    </ModalOverlay>
  );
}
