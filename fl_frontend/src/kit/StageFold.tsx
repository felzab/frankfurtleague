"use client";

import { useRef } from "react";

import { Button, Disclosure, DisclosurePanel, Heading } from "react-aria-components/Disclosure";
import { DisclosureGroup } from "react-aria-components/DisclosureGroup";

import { textOf } from "@/core/copy";

import { card } from "./cardStyles";
import { Chip } from "./Chip";
import { hoverLook } from "./hoverStyles";
import { Icon } from "./Icon";
import { tv } from "./tv";

import type { Copy, Words } from "@/core/copy";
import type { ReactNode } from "react";
import type { ChipProps } from "./Chip";

const fold = card({ fold: true });

const stage = tv({
  slots: {
    root: "",
    head: "",
    words: "flex min-w-0 flex-wrap items-baseline gap-x-2",
    title: "min-w-0 font-semibold break-words",
    detail: "font-numeric text-xs text-fg-muted",
    end: "flex shrink-0 items-center gap-2",
  },
  variants: {
    open: {
      // Beside the middle line a card is at most 28 rem wide and stands against the line.
      true: {
        root: fold.root({ class: "mb-2 lg:w-full lg:max-w-card lg:group-odd/stage:justify-self-end" }),
        head: fold.head(),
        title: "text-base",
        end: fold.end(),
      },
      // The hover band reaches 8 px past the words, which stand on the open card's edge; beside the middle line it
      // reaches towards the line alone, so it never leaves the block.
      false: {
        root: "group/fold -mx-2 lg:mx-0 lg:group-odd/stage:-me-2 lg:group-even/stage:-ms-2",
        head: `flex min-h-10 w-full cursor-pointer items-center gap-2 rounded-lg px-2 text-left text-fg lg:group-odd/stage:justify-end ${hoverLook({ host: "aria" })}`,
        words: "max-lg:flex-1 lg:group-odd/stage:justify-end",
        title: "text-sm",
      },
    },
    coming: { true: "" },
  },
  compoundVariants: [{ open: false, coming: true, class: { title: "font-medium text-fg-muted" } }],
});

/** The stages' folds, of which one at most is open. */
export function StageFolds({ open, children }: { open: string | undefined; children: ReactNode }) {
  return <DisclosureGroup defaultExpandedKeys={open === undefined ? [] : [open]}>{children}</DisclosureGroup>;
}

/** A stage that opens in place, a bare row while closed and a card while open. */
export function StageFold({
  id,
  title,
  detail,
  chip,
  dated = false,
  coming,
  children,
}: {
  id: string;
  title: Copy;
  detail?: Words;
  chip?: ChipProps;
  /** The body states the stage's dates, so the open card's head leaves them out. */
  dated?: boolean;
  coming: boolean;
  children: ReactNode;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  return (
    <Disclosure
      id={id}
      className={({ isExpanded }) => stage({ open: isExpanded }).root()}>
      {({ isExpanded }) => {
        const slots = stage({ open: isExpanded, coming });
        return (
          <>
            <Heading
              ref={heading}
              level={2}>
              <Button
                slot="trigger"
                // The card closing above can pull the pressed head out of the window; the browser's own search opens a
                // stage with no press, and scrolls to its hit.
                onPress={() => requestAnimationFrame(() => heading.current?.scrollIntoView({ block: "nearest" }))}
                data-kit-focus="inset"
                className={slots.head()}>
                <span className={slots.words()}>
                  <span className={slots.title()}>{title}</span>
                  {detail !== undefined && !(isExpanded && dated) && <span className={slots.detail()}>{textOf(detail)}</span>}
                </span>
                <span className={slots.end()}>
                  {isExpanded && chip !== undefined && <Chip {...chip} />}
                  <span className={fold.chevron()}>
                    <Icon
                      glyph="forward"
                      size={16}
                    />
                  </span>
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
