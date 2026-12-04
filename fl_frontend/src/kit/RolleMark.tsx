import { tv } from "./tv";

import type { Copy } from "@/core/copy";

// The chip's height, so the mark stands on a name's line as a chip does; its fill keeps its light value in the dark
// theme, so it wears no status hue.
const rolleMark = tv({
  base: "inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-md bg-brand-solid px-1 font-numeric text-xs font-semibold text-on-brand",
});

/**
 * What a block carrying a person's name takes in its `mark` prop, named as a chip's props are: the role as drawn, and
 * the role in a word.
 */
export type RolleMarkProps = {
  /** The role as the armband writes it, „C“ or „Co“. */
  label: Copy;
  /** The role in a word, „Kapitän“, which a screen reader hears in the drawn label's place. */
  spoken: Copy;
};

/** The role a player holds in a squad, as the armband says it, a boxed letter that stays whole where a long name is cut. */
export function RolleMark({ label, spoken }: RolleMarkProps) {
  return (
    <span className={rolleMark()}>
      <span aria-hidden>{label}</span>
      <span className="sr-only">{spoken}</span>
    </span>
  );
}
