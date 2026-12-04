"use client";

import { useEffect, useRef } from "react";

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

/**
 * A part of a page whose first control takes the focus once a dialog's act inside it has removed the control that
 * opened the dialog, which React Aria's restore falls back to rather than the page's top.
 */
export function ActScope({ children }: { children: ReactNode }) {
  return <FocusScope>{children}</FocusScope>;
}

/**
 * Marks a touched act sent, so that a dialog its act removes with the opener hands the focus to its `ActScope` as it
 * goes, since it closed before the touch and React Aria gave the focus back to the opener while it still stood.
 */
export function useFocusAfterTouch() {
  const scope = useFocusManager();
  const done = useRef(false);
  useEffect(
    () => () => {
      const focused = document.activeElement;
      if (done.current && (focused === null || focused === document.body)) scope?.focusFirst({ tabbable: true });
    },
    [scope],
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
