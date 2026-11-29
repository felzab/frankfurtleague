import { BlockBox } from "./BlockBox";
import { cardSurface } from "./cardStyles";
import { initials } from "./initials";
import { tv } from "./tv";

import type { Copy, RecordText } from "@/core/copy";

type Organiser = { name: RecordText; role: Copy };

const row = tv({
  slots: {
    // The box's own width decides its columns: two, or three, so the nine people stand in three full rows once three
    // fit, every entry under the one above it. Three turn at 32 rem: less their two 24-px gaps, 24-px padding and 1-px
    // border, each entry keeps 138 px, the 40-px mark, its 10-px gap and 88 px of words, which hold the longest name
    // („Maria-Lucia“, 78 px as drawn) whole. A phone's 360 px holds two of 139 px at the 16-px inset, the ninth alone in
    // the last row.
    root: `grid grid-cols-2 gap-x-4 gap-y-4 ${cardSurface()} p-4 @min-[32rem]:grid-cols-3 @min-[32rem]:gap-x-6 @min-[32rem]:p-6`,
    person: "flex min-w-0 items-center gap-2.5",
    avatar: "flex size-10 shrink-0 items-center justify-center rounded-full bg-bg-muted font-numeric text-sm font-semibold",
    words: "grid min-w-0",
    name: "truncate text-sm font-semibold",
    // An office runs to two words, so a role wraps, hyphenated in the document's German, rather than being cut.
    role: "text-xs hyphens-auto text-fg-muted",
  },
});

/** The people who run the league, in columns of one width, each beside the mark of their initials the rail draws. */
export function Organisers({ people }: { people: readonly Organiser[] }) {
  const slots = row();
  return (
    <BlockBox>
      <ul className={slots.root()}>
        {people.map((person) => (
          <li
            key={person.name.record}
            className={slots.person()}>
            <span
              aria-hidden
              className={slots.avatar()}>
              {initials(person.name.record)}
            </span>
            <span className={slots.words()}>
              <span className={slots.name()}>{person.name.record}</span>
              <span className={slots.role()}>{person.role}</span>
            </span>
          </li>
        ))}
      </ul>
    </BlockBox>
  );
}
