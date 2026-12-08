"use client";

import { useLayoutEffect, useRef, useState } from "react";
import Image from "next/image";

import { Button as AriaButton } from "react-aria-components/Button";
import { Dialog as AriaDialog } from "react-aria-components/Dialog";

import { COPY } from "@/core/copy/shared";

import { Button } from "./Button";
import { DialogOverlay } from "./DialogOverlay";
import { hoverLook } from "./hoverStyles";
import { pictureAddress } from "./Picture";
import { tv } from "./tv";
import { useOpenUntilHidden } from "./useOpenUntilHidden";

import type { Copy } from "@/core/copy";
import type { KeyboardEvent, ReactElement, ReactNode } from "react";
import type { HeldOpen } from "./useOpenUntilHidden";

/** A picture the viewer shows, `act` standing under it while it does, such as its report. */
export type ViewedPicture = { id: string; label: Copy; act?: ReactElement };

function Arrow({ way, isEnded, onPress }: { way: "previous" | "next"; isEnded: boolean; onPress: () => void }) {
  return (
    // Hidden from a finger, which swipes, and never by the width, since a mouse in a narrow window has no other way on.
    <span className="flex pointer-coarse:hidden">
      <Button
        icon={way === "previous" ? "back" : "forward"}
        label={way === "previous" ? COPY.shared.back : COPY.shared.verb.next}
        locked={isEnded || undefined}
        onPress={onPress}
      />
    </span>
  );
}

/** The viewer's content, mounted at each opening, so that it starts at the picture pressed. */
function Viewed({ pictures, start }: { pictures: readonly ViewedPicture[]; start: number }) {
  const strip = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState(start);
  useLayoutEffect(() => {
    if (strip.current !== null) strip.current.scrollLeft = start * strip.current.clientWidth;
  }, [start]);
  const shown = pictures[place];
  const several = pictures.length > 1;
  const step = (by: 1 | -1) => strip.current?.scrollBy({ left: by * strip.current.clientWidth, behavior: "instant" });
  const stepByKey = (event: KeyboardEvent<HTMLElement>) => {
    const by = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : null;
    // With a modifier the key is the browser's own, and one typed in the report's dialog bubbles here through React alone.
    if (by === null || event.altKey || event.metaKey || !event.currentTarget.contains(event.target as Node)) return;
    event.preventDefault();
    step(by);
  };
  return (
    // React Aria's dialog takes no key handler of its own.
    <div
      role="presentation"
      onKeyDown={stepByKey}
      className="contents">
      <AriaDialog
        data-kit-focus
        // Dark in both themes, as a picture is viewed.
        data-theme="dark"
        aria-label={shown?.label}
        className="grid h-full min-w-0 grid-rows-[auto_minmax(0,1fr)_auto] bg-bg text-fg [--focus-ring:var(--on-brand)]">
        <div className="flex items-center justify-between gap-3 py-2 ps-4 pe-2">
          <span className="font-numeric text-sm text-fg-muted">{several && COPY.shared.ofTotal(place + 1, pictures.length)}</span>
          <Button
            slot="close"
            icon="close"
            label={COPY.shared.close}
          />
        </div>
        <div className="flex min-w-0 items-center pointer-fine:gap-4 pointer-fine:px-4">
          {several && (
            <Arrow
              way="previous"
              isEnded={place === 0}
              onPress={() => step(-1)}
            />
          )}
          <div
            ref={strip}
            onScroll={({ currentTarget }) => setPlace(Math.round(currentTarget.scrollLeft / currentTarget.clientWidth))}
            // Contained, so a swipe past the first picture is not the browser's way back.
            className="flex h-full min-w-0 flex-1 snap-x snap-mandatory [scrollbar-width:none] overflow-x-auto overscroll-x-contain">
            {pictures.map((picture, index) => (
              <div
                key={picture.id}
                className="relative h-full w-full shrink-0 snap-center">
                {/* The neighbours alone, since Chromium loads lazy images several screens ahead, which the shown one then waits for. */}
                {Math.abs(index - place) <= 1 && (
                  <Image
                    src={pictureAddress(picture.id)}
                    alt={picture.label}
                    fill
                    sizes="100vw"
                    // Never drawn larger than it is stored, which would blur a person's photo over a whole desktop.
                    className="object-scale-down"
                  />
                )}
              </div>
            ))}
          </div>
          {several && (
            <Arrow
              way="next"
              isEnded={place === pictures.length - 1}
              onPress={() => step(1)}
            />
          )}
        </div>
        {shown?.act !== undefined && (
          <div
            key={shown.id}
            className="flex justify-center p-4">
            {shown.act}
          </div>
        )}
      </AriaDialog>
    </div>
  );
}

/** Pictures over the whole screen, the browser's own scroll snapping moving between them under the finger. */
export function PictureViewer({ pictures, start = 0, open }: { pictures: readonly ViewedPicture[]; start?: number; open: HeldOpen }) {
  const [isOpen, setOpen] = useOpenUntilHidden(open);
  return (
    <DialogOverlay
      width="screen"
      isOpen={isOpen}
      onOpenChange={setOpen}>
      <Viewed
        pictures={pictures}
        start={start}
      />
    </DialogOverlay>
  );
}

const press = tv({
  slots: {
    // Above a row's stretched link, so a press on the picture opens it, and 44 px to a finger around a 32-px mark.
    root: "group/toggle relative z-10 inline-flex shrink-0 after:absolute after:-inset-1.5 after:content-['']",
    layer: `absolute inset-0 ${hoverLook({ host: "toggle" })}`,
  },
  variants: {
    kind: {
      spieler: { root: "rounded-full", layer: "rounded-full" },
      team: { root: "rounded-lg", layer: "rounded-lg" },
    },
  },
});

export function PicturePress({ kind, picture, children }: { kind: "spieler" | "team"; picture: ViewedPicture; children: ReactNode }) {
  const [isOpen, setOpen] = useState(false);
  const slots = press({ kind });
  return (
    <>
      <AriaButton
        data-kit-focus="ring"
        aria-label={picture.label}
        onPress={() => setOpen(true)}
        className={slots.root()}>
        {children}
        <span className={slots.layer()} />
      </AriaButton>
      <PictureViewer
        pictures={[picture]}
        open={{ isOpen, onOpenChange: setOpen }}
      />
    </>
  );
}
