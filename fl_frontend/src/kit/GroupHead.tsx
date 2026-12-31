import { columnHead } from "./cardStyles";

import type { Copy } from "@/core/copy";

/**
 * The head of one group inside a card, set as a table's column heads are so the card's own head stays its one band, at
 * the rung under the heading it stands beneath.
 */
export function GroupHead({ text, inset, level = 3 }: { text: Copy; inset?: "cells" | "rows"; level?: 2 | 3 }) {
  const slots = columnHead({ inset });
  const Heading = level === 2 ? "h2" : "h3";
  // Under enlarged text it takes a second line, where a table's column heads keep one, rather than widen its card.
  return <Heading className={slots.text({ class: `flex h-auto min-h-10 items-center whitespace-normal ${slots.rule()}` })}>{text}</Heading>;
}
