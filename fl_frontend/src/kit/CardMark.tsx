import { tv } from "./tv";

import type { FLCardColour } from "@/core/generated/client/types";

const cardMark = tv({
  base: "inline-block h-3.5 w-2.5 shrink-0 rounded-sm inset-ring inset-ring-karte-rand",
  variants: {
    colour: {
      gelb: "bg-karte-gelb",
      rot: "bg-karte-rot",
      // Half and half, the yellow first as it was shown first, and wider than one card so each half still reads.
      gelb_rot: "w-3.5 bg-linear-to-r from-karte-gelb from-50% to-karte-rot to-50%",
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
