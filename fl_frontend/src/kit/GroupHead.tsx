import { textOf } from "@/core/copy";

import { columnHead, stacked } from "./cardStyles";

import type { Words } from "@/core/copy";
import type { ReactNode } from "react";

type GroupHeadProps = { text: Words; inset?: "cells" | "rows"; level?: 2 | 3 | 4 };

/**
 * The head of one group inside a card, set as a table's column heads are so the card's own head stays its one band, at
 * the rung under the heading it stands beneath.
 */
export function GroupHead({ text, inset, level = 3 }: GroupHeadProps) {
  const slots = columnHead({ inset });
  const Heading = `h${level}` as const;
  // Under enlarged text it takes a second line, where a table's column heads keep one, rather than widen its card.
  return (
    <Heading className={slots.text({ class: `flex h-auto min-h-10 items-center whitespace-normal ${slots.rule()}` })}>{textOf(text)}</Heading>
  );
}

/** One group of a card's several, under its head. */
export function HeadedGroup({ children, ...head }: GroupHeadProps & { children: ReactNode }) {
  return (
    <section className={stacked()}>
      <GroupHead {...head} />
      {/* A box of their own, so the first row draws no line under the head's. */}
      <div>{children}</div>
    </section>
  );
}
