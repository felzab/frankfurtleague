import { textOf } from "@/core/copy";
import { ERGEBNIS_SEPARATOR } from "@/core/format";

import { CardMark } from "./CardMark";
import { cardSurface, columnHead, rowHeight, stacked } from "./cardStyles";
import { CutText } from "./CutText";
import { Icon } from "./Icon";
import { tv } from "./tv";

import type { Copy, Words } from "@/core/copy";
import type { Pair } from "@/core/format";
import type { FLCardColour, FLSpielSide } from "@/core/generated/client/types";

/** A goal with the score after it, or a card. */
export type SpielEvent = {
  /** The side it stands under, a goal's the one it counts for, so an own goal stands opposite its player's club. */
  side: FLSpielSide;
  minute: Copy;
  name: Words;
  /** What happened in a word, so neither a mark's shape nor its colour says it alone. */
  kind: Copy;
  /** The whole event as a screen reader hears it, in place of the drawn row. */
  spoken: Copy;
} & ({ score: Pair; colour?: never } | { colour: FLCardColour; score?: never });

/** The head and every row share the columns, so each club's name stands over its own events. */
const columns = tv({ base: "grid grid-cols-[minmax(0,1fr)_3.5rem_minmax(0,1fr)] items-center" });

const events = tv({
  slots: {
    root: cardSurface({ class: "overflow-hidden" }),
    head: columnHead().text({ class: `${columns()} ${columnHead().rule()}` }),
    club: "min-w-0 truncate",
    row: `${columns()} ${rowHeight()} px-3 py-2`,
    half: "flex min-w-0 items-center gap-2.5",
    // As wide as the widest mark, so the names stand at one edge whatever mark each carries.
    mark: "flex w-4 shrink-0 justify-center",
    words: "grid min-w-0 gap-0.5",
    name: "min-w-0 text-sm font-semibold wrap-break-word",
    kind: "text-xs text-fg-muted",
    middle: "col-start-2 row-start-1 grid justify-items-center gap-0.5 font-numeric whitespace-nowrap",
    minute: "text-xs text-fg-muted",
    score: "text-sm",
  },
  variants: {
    side: {
      // Mirrored, so both halves' marks stand at the middle column.
      team1: { club: "text-end", half: "col-start-1 row-start-1 flex-row-reverse text-end" },
      team2: { club: "col-start-3", half: "col-start-3 row-start-1" },
    },
  },
});

const figure = tv({ variants: { moved: { true: "font-bold" } } });

function EventRow({ event }: { event: SpielEvent }) {
  const slots = events({ side: event.side });
  return (
    <div
      aria-hidden
      className={slots.row()}>
      <div className={slots.half()}>
        <span className={slots.mark()}>
          {event.colour === undefined ? (
            <Icon
              glyph="tor"
              size={16}
            />
          ) : (
            <CardMark colour={event.colour} />
          )}
        </span>
        <span className={slots.words()}>
          <span className={slots.name()}>{textOf(event.name)}</span>
          <span className={slots.kind()}>{event.kind}</span>
        </span>
      </div>
      <div className={slots.middle()}>
        <span className={slots.minute()}>{event.minute}</span>
        {event.score !== undefined && (
          <span className={slots.score()}>
            <span className={figure({ moved: event.side === "team1" })}>{event.score.team1}</span>
            {ERGEBNIS_SEPARATOR}
            <span className={figure({ moved: event.side === "team2" })}>{event.score.team2}</span>
          </span>
        )}
      </div>
    </div>
  );
}

/** A match's goals and cards in the order they fell, each on its side of the minute and the score, as the match's head stands. */
export function SpielEvents({ label, teams, items }: { label: Copy; teams: Record<FLSpielSide, Words>; items: readonly SpielEvent[] }) {
  const slots = events();
  return (
    <div className={slots.root()}>
      <div className={slots.head()}>
        <CutText
          text={textOf(teams.team1)}
          className={slots.club({ side: "team1" })}
        />
        <CutText
          text={textOf(teams.team2)}
          className={slots.club({ side: "team2" })}
        />
      </div>
      <ol aria-label={label}>
        {items.map((event, index) => (
          <li
            key={index}
            className={stacked()}>
            <span className="sr-only">{event.spoken}</span>
            <EventRow event={event} />
          </li>
        ))}
      </ol>
    </div>
  );
}
