import { COPY } from "@/core/copy/shared";

import type { Words } from "@/core/copy";
import type { Pair } from "@/core/format";
import type { FLSaisonPhase, FLSonderereignis, FLSpielSide } from "@/core/generated/client/types";
import type { ScoreOutcome } from "@/kit/ScoreRows";

/**
 * Whether a Sonderereignis, or a select's choice of one, is one of the two no-shows, whose goals the league composes from
 * the season's rules and which take no goal of their own.
 */
export const isNoShow = (sonderereignis: string | null) => sonderereignis === "nichtantreten_team1" || sonderereignis === "nichtantreten_team2";

export const creditedSide = ({ side, eigentor }: { side: FLSpielSide; eigentor: boolean }): FLSpielSide =>
  eigentor ? (side === "team1" ? "team2" : "team1") : side;

/** A minute as the report writes it, „45+2“, as its minute and its added time, a minute without added time `+0`. */
const minuteOf = (minute: string): [number, number] => {
  const [base = "0", added = "0"] = minute.split("+");
  return [Number(base), Number(added)];
};

/** Orders two of a report's minutes in the order they were played: „45+2“ after „45“ and before „46“. */
export const byMinute = (one: string, other: string): number => {
  const [a, b] = [minuteOf(one), minuteOf(other)];
  return a[0] - b[0] || a[1] - b[1];
};

/** A side as the rule reads it: its goals alone, `null` while none are entered. */
type Side = { readonly tore: number | null } | null;

/**
 * Whether a fixture takes a shoot-out, a match with both sides' goals entered and level that no no-show decided, in the
 * group only where `inGruppenphase` says the season plays one there: the one case where the write keeps it.
 */
export function admitsElfmeterschiessen(
  saisonPhase: FLSaisonPhase,
  inGruppenphase: boolean,
  team1: Side,
  team2: Side,
  sonderereignis: FLSonderereignis | null,
): boolean {
  if (saisonPhase === "gruppenphase" && !inGruppenphase) return false;

  // A no-show's award is composed from the season's `forfeit_ergebnis`, which a grandfathered season may hold level, so a
  // kept shoot-out would advance the club that never appeared.
  if (isNoShow(sonderereignis)) return false;

  const tore1 = team1?.tore ?? null;
  const tore2 = team2?.tore ?? null;
  return tore1 !== null && tore2 !== null && tore1 === tore2;
}

/**
 * Whether the write refuses a match that takes a shoot-out without one, as it does in the group, where no event such as
 * an abandonment ended the match before it; a knockout match may wait for its own.
 */
export const needsElfmeterschiessen = (saisonPhase: FLSaisonPhase, sonderereignis: FLSonderereignis | null): boolean =>
  saisonPhase === "gruppenphase" && sonderereignis === null;

export function scoreOutcome(tore: Pair, added: Pair | null, names: readonly [Words, Words]): ScoreOutcome {
  const words = COPY.spielplan;
  const score = words.score(tore, added);
  const [one, other] = [tore.team1 + (added?.team1 ?? 0), tore.team2 + (added?.team2 ?? 0)];
  if (one === other) return { text: words.drawn(score), tone: "unentschieden" };
  return { text: words.wins(one > other ? names[0] : names[1], score), tone: "sieg" };
}
