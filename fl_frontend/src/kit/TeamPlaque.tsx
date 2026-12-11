import { tv } from "./tv";

import type { Copy, RecordText } from "@/core/copy";

const plaqueLook = tv({
  // `align-middle` centres it on the line where it stands in a line of text, as inside a table row's link;
  // a flex or grid parent, which centres it everywhere else, ignores it.
  base: "inline-flex h-6 w-10 shrink-0 items-center justify-center rounded-md align-middle font-numeric text-xs tracking-display uppercase",
  variants: {
    known: {
      // The text colour at 12 % over whatever it stands on, so it rises one step off the page, a card and a
      // card's head alike, in both themes.
      true: "bg-fg/12 font-semibold text-fg",
      // A side the draw has not settled, its source standing in place of a club.
      false: "border border-dashed border-border-control bg-transparent font-medium text-fg-muted",
    },
    muted: {
      true: "text-fg-muted",
    },
    struck: {
      true: "",
    },
    // A bracket eight matches wide, whose card draws the narrow form under 64 rem rather than 42.
    eighth: {
      true: "",
    },
  },
  // The side that did not turn up, struck where its plaque stands for its club alone: on a bracket's narrow card, which
  // draws the plaque without its name, which bears the strike on a wider one.
  compoundVariants: [
    { struck: true, eighth: false, class: "@max-2xl:line-through" },
    { struck: true, eighth: true, class: "@max-5xl:line-through" },
  ],
});

/**
 * What a plaque holds: the club's Kürzel, its record's own data, or, for a side not yet known, its source short,
 * „A1“ or „S25“, and `null` for a side with neither a club nor a source yet.
 */
export type Plaque = RecordText | { quelle: Copy | null };

export function TeamPlaque({
  plaque: held,
  muted = false,
  struck = false,
  eighth = false,
}: {
  plaque: Plaque;
  muted?: boolean;
  struck?: boolean;
  eighth?: boolean;
}) {
  return "record" in held ? (
    <span className={plaqueLook({ known: true, muted, struck, eighth })}>{held.record}</span>
  ) : (
    <span className={plaqueLook({ known: false })}>{held.quelle}</span>
  );
}
