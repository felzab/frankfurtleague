"use client";

import { Button, Disclosure, DisclosurePanel, Heading } from "react-aria-components/Disclosure";
import { DisclosureGroup } from "react-aria-components/DisclosureGroup";

import { textOf } from "@/core/copy";

import { card, cardSurface, headGround } from "./cardStyles";
import { hoverLook } from "./hoverStyles";
import { Icon } from "./Icon";
import { tv } from "./tv";

import type { Copy, Words } from "@/core/copy";
import type { ReactNode } from "react";

const fold = card({ fold: true });

// One shape open and closed, so a press moves none of the head's words: only the box's border and ground follow it.
const stage = tv({
  slots: {
    root: "group/fold grid min-w-0 content-start overflow-hidden rounded-lg border text-fg lg:w-full lg:max-w-card lg:group-odd/stage:justify-self-end",
    // 38 px and the box's two border lines make the 40-px row the line's points stand beside.
    head: `flex min-h-9.5 w-full cursor-pointer items-center gap-2 px-4 py-1 text-left lg:group-odd/stage:justify-end ${hoverLook({ host: "aria" })}`,
    words: "flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2 lg:flex-initial lg:group-odd/stage:justify-end",
    title: "min-w-0 text-sm font-semibold break-words",
    detail: "font-numeric text-xs text-fg-muted",
  },
  variants: {
    open: {
      true: { root: cardSurface(), head: headGround() },
      // Beside the middle line the hover band fits its words and reaches towards the line alone, so it never leaves the box.
      false: { root: "border-transparent", head: "rounded-[calc(var(--radius-lg)-1px)] lg:w-fit lg:group-odd/stage:ms-auto" },
    },
    coming: { true: { title: "font-medium" } },
  },
  compoundVariants: [{ open: false, coming: true, class: { title: "text-fg-muted" } }],
});

/**
 * Keeps a pressed head where it stands, since a card closing above would pull it up the window: the page scrolls by the
 * head's move in the next frame, once React Aria has hidden that card and before the browser paints.
 */
function holdInWindow(head: Element) {
  const { top } = head.getBoundingClientRect();
  requestAnimationFrame(() => window.scrollBy({ top: head.getBoundingClientRect().top - top, behavior: "instant" }));
}

/** The stages' folds, of which one at most is open. */
export function StageFolds({ open, children }: { open: string | undefined; children: ReactNode }) {
  return <DisclosureGroup defaultExpandedKeys={open === undefined ? [] : [open]}>{children}</DisclosureGroup>;
}

export function StageFold({
  id,
  title,
  detail,
  status,
  coming,
  children,
}: {
  id: string;
  title: Copy;
  detail?: Words;
  /** The stage's state in a word, for a screen reader alone. */
  status?: Copy;
  coming: boolean;
  children: ReactNode;
}) {
  return (
    <Disclosure
      id={id}
      className={({ isExpanded }) => stage({ open: isExpanded }).root()}>
      {({ isExpanded }) => {
        const slots = stage({ open: isExpanded, coming });
        return (
          <>
            <Heading level={2}>
              <Button
                slot="trigger"
                // Held where React Aria toggles: a key at its press's start, a pointer at its end.
                onPressStart={({ pointerType, target }) => {
                  if (pointerType === "keyboard") holdInWindow(target);
                }}
                onPress={({ pointerType, target }) => {
                  if (pointerType !== "keyboard") holdInWindow(target);
                }}
                data-kit-focus="inset"
                className={slots.head()}>
                <span className={slots.words()}>
                  <span className={slots.title()}>{title}</span>
                  {detail !== undefined && <span className={slots.detail()}>{textOf(detail)}</span>}
                </span>
                {status !== undefined && <span className="sr-only">{status}</span>}
                <span className={fold.chevron()}>
                  <Icon
                    glyph="forward"
                    size={16}
                  />
                </span>
              </Button>
            </Heading>
            <DisclosurePanel className={fold.body()}>{children}</DisclosurePanel>
          </>
        );
      }}
    </Disclosure>
  );
}
