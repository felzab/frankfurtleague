"use client";

import { Fragment, useLayoutEffect, useState } from "react";
import { usePathname } from "next/navigation";

import { DialogTrigger } from "react-aria-components/Dialog";
import { Sheet as AriaSheet, SheetBackdrop, SheetContent, SheetOverlay } from "react-aria-components/Sheet";

import { textOf } from "@/core/copy";

import { tv } from "./tv";
import { useOpenUntilHidden } from "./useOpenUntilHidden";

import type { Copy, Words } from "@/core/copy";
import type { ReactElement, ReactNode } from "react";

const sheet = tv({
  slots: {
    root: "@container flex max-h-[92%] w-full flex-col overflow-clip rounded-t-xl bg-bg-overlay text-base text-fg shadow-dialog",
    content: "box-border h-full min-h-0 enlarged-words",
  },
  variants: {
    belowTrigger: {
      // Never waits for the sheet's `data-expanded`, which a fraction of a pixel withholds on a phone's uneven pixel ratio.
      false: { content: "overflow-auto overscroll-auto px-2 pb-[calc(1.5rem+var(--sheet-scroll-padding-y))]" },
      // A head over a list that scrolls by itself, so the content holds still.
      true: { root: "max-h-[70%]", content: "flex flex-col overflow-hidden" },
    },
  },
});

/** The scrim from under the control left in view above the sheet, held to the screen, since the overlay is as long as the page. */
const BELOW_TRIGGER = { position: "fixed", inset: "max(20%, 8rem) 0 0" } as const;

/**
 * The bottom sheet itself, a column so the content takes what the handle leaves: at the whole height React Aria sets,
 * its foot would be cut, and a long list's end with it.
 */
export function SheetFrame({
  label,
  isOpen,
  onOpenChange,
  belowTrigger = false,
  children,
}: {
  label: Words;
  isOpen?: boolean;
  onOpenChange?: (isOpen: boolean) => void;
  /**
   * Over a control the person still needs to see, such as the pitch's spot it fills: at most 70 % of the screen, the
   * control in the fifth at its top or its first 128 px, which no scrim dims.
   */
  belowTrigger?: boolean;
  children: ReactNode;
}) {
  // Each hide of the page mounts the overlay afresh and closed, since React Aria ends a sheet's exit only when the observer
  // the hide disconnects sees it leave (adobe/react-spectrum#11086).
  const [hides, setHides] = useState(0);
  useLayoutEffect(() => () => setHides((count) => count + 1), []);
  const s = sheet({ belowTrigger });
  return (
    <SheetOverlay
      key={hides}
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      className="z-50">
      <SheetBackdrop
        swipeAnimation="kit-sheet-backdrop"
        style={belowTrigger ? BELOW_TRIGGER : undefined}
        className="bg-scrim backdrop-blur-scrim"
      />
      <AriaSheet className={s.root()}>
        {/* The handle: the sheet follows a swipe down and closes past its edge. */}
        <div className="mx-auto mt-3 mb-2 h-1 w-9 shrink-0 rounded-full bg-border-control/60" />
        <SheetContent
          aria-label={textOf(label)}
          data-kit-focus
          className={s.content()}>
          {children}
        </SheetContent>
      </AriaSheet>
    </SheetOverlay>
  );
}

/**
 * More on a phone, a sheet from the bottom, opened by `DialogTrigger`, since React Aria's `SheetTrigger` takes off the
 * mark that shows its trigger pressed while the sheet stands.
 */
export function Sheet({ label, trigger, children }: { label: Copy; trigger: ReactElement; children: ReactNode }) {
  const [isOpen, setOpen] = useOpenUntilHidden();
  return (
    <DialogTrigger
      isOpen={isOpen}
      onOpenChange={setOpen}>
      {trigger}
      <SheetFrame label={label}>{children}</SheetFrame>
    </DialogTrigger>
  );
}

/**
 * Its children afresh on every page: a sheet the layout keeps would otherwise stay open after one of its links
 * led on, since a layout outlives the page it surrounds.
 */
export function FreshPerPage({ children }: { children: ReactNode }) {
  return <Fragment key={usePathname()}>{children}</Fragment>;
}
