import { textOf } from "@/core/copy";
import { COPY } from "@/core/copy/shared";
import { formatOrdinal } from "@/core/format";
import { SERVER_COPY } from "@/core/serverCopy";

import { TeamPlaque } from "./TeamPlaque";
import { tv } from "./tv";

import type { RecordText } from "@/core/copy";

/** A placed club: its name and its Kürzel, its record's own data. */
type Placed = { name: RecordText; plaque: RecordText };

/** A decided place: its club, or `null` where the place is vacant, its club having left the season by then. */
export type Platz = Placed | null;

const podium = tv({
  slots: {
    // From `lg` the card is stretched to the hero's height, and the steps take the spare height while place 4 keeps its foot.
    root: "grid lg:grid-rows-[1fr_auto]",
    steps: "grid grid-cols-3 items-end gap-2 px-4 pt-4 lg:items-stretch",
    // From `lg` an empty first row shares the spare height with its step at 26 : 18 : 13, so a taller row grows every step
    // by its own share and the order of heights stays.
    platzCell: "grid min-w-0 justify-items-center gap-2 text-center lg:before:content-['']",
    // The name fills its step's column, since a centred item is as wide as its longest word, and a one-word name such as
    // „Elisabethenschule“ would run into the next column on a phone.
    who: "grid w-full min-w-0 justify-items-center gap-1",
    name: "w-full min-w-0 text-sm font-semibold break-words hyphens-auto",
    step: "flex w-full justify-center rounded-t-lg pt-2 font-heading text-2xl tracking-display",
    fourth: "flex items-center gap-3 border-t border-border px-4 py-3 text-sm",
    platz4: "shrink-0 text-fg-muted",
  },
  variants: {
    platz: {
      1: {
        platzCell: "col-start-2 row-start-1 lg:grid-rows-[0fr_auto_26fr]",
        step: "h-26 bg-brand-solid text-on-brand lg:h-auto lg:min-h-26",
      },
      2: { platzCell: "col-start-1 row-start-1 lg:grid-rows-[8fr_auto_18fr]", step: "h-18 bg-bg-muted text-fg lg:h-auto lg:min-h-18" },
      3: { platzCell: "col-start-3 row-start-1 lg:grid-rows-[13fr_auto_13fr]", step: "h-13 bg-bg-muted text-fg lg:h-auto lg:min-h-13" },
    },
  },
});

/**
 * A place's plaque and name, a vacant place's label muted one rung under a name, so it says why without standing where
 * a club's name would.
 */
function Who({ team, nameClass }: { team: Platz; nameClass: string }) {
  return team === null ? (
    <>
      <span aria-hidden>
        <TeamPlaque plaque={{ quelle: COPY.shared.noValue }} />
      </span>
      <span className="min-w-0 text-xs text-fg-muted">{SERVER_COPY.landing.saison.vacant}</span>
    </>
  ) : (
    <>
      <TeamPlaque plaque={team.plaque} />
      <span className={nameClass}>{textOf(team.name)}</span>
    </>
  );
}

/**
 * The decided season's places 1 to 3 on a three-step podium and place 4 under it, with no box of its own, since the
 * season card's body holds it.
 */
export function Podium({ plaetze }: { plaetze: readonly [Platz, Platz, Platz, Platz] }) {
  const [first, second, third, fourth] = plaetze;
  const slots = podium();
  return (
    <div className={slots.root()}>
      <ol className={slots.steps()}>
        {[first, second, third].map((team, index) => {
          const platz = (index + 1) as 1 | 2 | 3;
          const look = podium({ platz });
          return (
            // The list's own order tells a screen reader the place, so the step's figure is hidden from it.
            <li
              key={platz}
              className={look.platzCell()}>
              <span className={look.who()}>
                <Who
                  team={team}
                  nameClass={look.name()}
                />
              </span>
              <span
                aria-hidden
                className={look.step()}>
                {formatOrdinal(platz)}
              </span>
            </li>
          );
        })}
      </ol>
      <p className={slots.fourth()}>
        <span className={slots.platz4()}>{SERVER_COPY.landing.saison.platz(4)}</span>
        <Who
          team={fourth}
          nameClass="min-w-0 font-medium wrap-anywhere"
        />
      </p>
    </div>
  );
}
