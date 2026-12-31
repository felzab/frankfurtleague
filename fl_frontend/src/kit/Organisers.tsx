import { textOf } from "@/core/copy";

import { BlockBox } from "./BlockBox";
import { cardSurface } from "./cardStyles";
import { initials } from "./initials";
import { tv } from "./tv";

import type { RecordText, Words } from "@/core/copy";

type Organiser = { name: RecordText; role: Words };

const row = tv({
  slots: {
    // Three columns from 32 rem of the box, the first width where each entry's 88 px of words hold the longest name,
    // „Maria-Lucia“ at 78 px, whole, so the nine people stand in three full rows; one where enlarged text leaves two no
    // room for the words.
    root: `grid grid-cols-2 gap-x-4 gap-y-4 ${cardSurface()} p-4 @max-[14rem]:grid-cols-1 @min-[32rem]:grid-cols-3 @min-[32rem]:gap-x-6 @min-[32rem]:p-6`,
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
      <ul
        role="list"
        className={slots.root()}>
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
              <span className={slots.role()}>{textOf(person.role)}</span>
            </span>
          </li>
        ))}
      </ul>
    </BlockBox>
  );
}
