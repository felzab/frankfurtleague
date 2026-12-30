import { BlockBox } from "./BlockBox";
import { tv } from "./tv";

import type { ReactElement, ReactNode } from "react";

const grid = tv({
  base: "grid gap-6",
  variants: {
    across: {
      2: "@2xl:grid-cols-2",
      3: "@2xl:grid-cols-3",
    },
  },
});

/** Cards side by side, the box rather than the screen deciding, since the rail resizes it under one viewport. */
export function CardGrid({
  across = 2,
  children,
}: {
  across?: 2 | 3;
  /** The kit's `Card`s, in their order of reading. */
  children: ReactNode;
}) {
  return (
    <BlockBox>
      <div className={grid({ across })}>{children}</div>
    </BlockBox>
  );
}

/**
 * A page's cards: side by side in the grid, or a lone one at the content's width, beside which the grid's second column
 * would stand empty.
 */
export function Cards({ boxes, children }: { boxes: number; children: ReactNode }) {
  return boxes === 1 ? children : <CardGrid>{children}</CardGrid>;
}

const cardStack = tv({ base: "grid content-start gap-6" });

/**
 * Cards in two fixed columns, each stacking its own, so a folding card moves only those under it and none across; a
 * column holding no card is not drawn.
 */
export function CardStacks({ left, right }: { left: readonly ReactElement[]; right: readonly ReactElement[] }) {
  return (
    <Cards boxes={[left, right].filter((stack) => stack.length > 0).length}>
      {left.length > 0 && <div className={cardStack()}>{left}</div>}
      {right.length > 0 && <div className={cardStack()}>{right}</div>}
    </Cards>
  );
}
