"use client";

// A card whose body folds is a module of its own, so a page placing only plain cards ships none of the fold's client
// code.
import { Button, Disclosure, DisclosurePanel, Heading } from "react-aria-components/Disclosure";

import { textOf } from "@/core/copy";

import { card } from "./cardStyles";
import { Icon } from "./Icon";

import type { Words } from "@/core/copy";
import type { ReactNode } from "react";

/**
 * `Card`'s folded form, not `<details>`, since a heading inside `<summary>` is not a heading in every reader, and
 * folded on every screen unless `open`, so that the server's markup is its first frame everywhere.
 */
export function CardFold({
  title,
  level = 2,
  count,
  open,
  children,
}: {
  title: Words;
  /** The title's heading step: the third under a section's own heading. */
  level?: 2 | 3;
  count?: number;
  open?: boolean;
  children: ReactNode;
}) {
  const s = card({ body: "rows", fold: true });
  return (
    <Disclosure
      key={String(open === true)}
      className={s.root({ class: "break-inside-avoid" })}
      defaultExpanded={open === true}>
      <Heading level={level}>
        <Button
          slot="trigger"
          data-kit-focus="inset"
          className={s.head()}>
          <span className={s.title()}>
            <span className={s.chevron()}>
              <Icon
                glyph="forward"
                size={16}
              />
            </span>
            <span className="min-w-0">{textOf(title)}</span>
          </span>
          {count !== undefined && <span className={s.count()}>{count}</span>}
        </Button>
      </Heading>
      {/* On paper every fold stands open, since nobody presses it there. */}
      <DisclosurePanel className={s.body({ class: "print:block! print:[content-visibility:visible]!" })}>{children}</DisclosurePanel>
    </Disclosure>
  );
}
