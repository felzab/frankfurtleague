import { tv } from "./tv";

import type { FLCardColour } from "@/core/generated/client/types";

const cardMark = tv({
  // The fills are the status hues, which keep their contrast on every ground in both themes; the destructive button's
  // red is darker than a dark card allows.
  base: "inline-block h-3.5 w-2.5 shrink-0 rounded-sm",
  variants: {
    colour: {
      gelb: "bg-warn",
      rot: "bg-danger",
      // Half and half, the yellow first as it was shown first, and wider than one card so each half still reads.
      gelb_rot: "w-3.5 bg-linear-to-r from-warn from-50% to-danger to-50%",
    },
  },
});

/** For the eye alone, since the word it never stands without names the colour. */
export function CardMark({ colour }: { colour: FLCardColour }) {
  return (
    <span
      aria-hidden
      className={cardMark({ colour })}
    />
  );
}
