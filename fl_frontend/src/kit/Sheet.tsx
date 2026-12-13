"use client";

import { Fragment, useLayoutEffect, useState } from "react";
import { usePathname } from "next/navigation";

import { DialogTrigger } from "react-aria-components/Dialog";
import { Sheet as AriaSheet, SheetBackdrop, SheetContent, SheetOverlay } from "react-aria-components/Sheet";

import { tv } from "./tv";
import { useOpenUntilHidden } from "./useOpenUntilHidden";

import type { Copy } from "@/core/copy";
import type { ReactElement, ReactNode } from "react";

const sheet = tv({
  base: "flex max-h-[92%] w-full flex-col overflow-clip rounded-t-xl bg-bg-overlay text-base text-fg shadow-dialog",
  variants: { belowTrigger: { true: "max-h-[70%]" } },
});

/**
 * The bottom sheet itself, a column so the content takes what the handle leaves: at the whole height React Aria sets,
 * it never counts as wholly in view, the one state in which it scrolls, so a long list's end could not be reached.
 */
export function SheetFrame({
  label,
  isOpen,
  onOpenChange,
  belowTrigger = false,
  children,
}: {
  label: Copy;
  isOpen?: boolean;
  onOpenChange?: (isOpen: boolean) => void;
  /** Over a control the person still needs to see, such as the pitch's spot it fills: at most 70 % of the screen, the rest left above it. */
  belowTrigger?: boolean;
  children: ReactNode;
}) {
  // Each hide of the page mounts the overlay afresh and closed, since React Aria ends a sheet's exit only when the observer
  // the hide disconnects sees it leave (adobe/react-spectrum#11086).
  const [hides, setHides] = useState(0);
  useLayoutEffect(() => () => setHides((count) => count + 1), []);
  return (
    <SheetOverlay
      key={hides}
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      className="group/sheet z-50">
      <SheetBackdrop
        swipeAnimation="kit-sheet-backdrop"
        className="bg-scrim backdrop-blur-scrim"
      />
      <AriaSheet className={sheet({ belowTrigger })}>
        {/* The handle: the sheet follows a swipe down and closes past its edge. */}
        <div className="mx-auto mt-3 mb-2 h-1 w-9 shrink-0 rounded-full bg-border-control/60" />
        <SheetContent
          aria-label={label}
          data-kit-focus
          className="box-border h-full min-h-0 overflow-hidden px-2 pb-[calc(1.5rem+var(--sheet-scroll-padding-y))] group-data-expanded/sheet:overflow-auto">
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
