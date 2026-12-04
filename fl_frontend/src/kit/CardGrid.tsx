import { BlockBox } from "./BlockBox";
import { tv } from "./tv";

import type { ReactNode } from "react";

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
