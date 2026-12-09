import { COPY } from "@/core/copy/shared";

import type { Words } from "@/core/copy";
import type { Pair } from "@/core/format";
import type { FLSaisonPhase, FLSonderereignis, FLSpielSide } from "@/core/generated/client/types";
import type { ScoreOutcome } from "@/kit/ScoreRows";

/** Whether a Sonderereignis, or a select's choice of one, is one of the two no-shows, whose side did not turn up. */
export const isNoShow = (sonderereignis: string | null) => sonderereignis === "nichtantreten_team1" || sonderereignis === "nichtantreten_team2";

/**
 * Whether a Sonderereignis, or a select's choice of one, is a forfeit, a no-show or a match the league declared lost:
 * the league composes its goals from the season's rules, so it takes no goal of its own.
 */
export const isForfeit = (sonderereignis: string | null) =>
  isNoShow(sonderereignis) || sonderereignis === "spielverlust_team1" || sonderereignis === "spielverlust_team2";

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
 * Whether the write keeps a shoot-out on the match: level goals no forfeit decided, in the group only where the season
 * plays one there.
 */
export function admitsElfmeterschiessen(
  saisonPhase: FLSaisonPhase,
  elfmeterschiessenInGruppenphase: boolean,
  team1: Side,
  team2: Side,
  sonderereignis: FLSonderereignis | null,
): boolean {
  if (saisonPhase === "gruppenphase" && !elfmeterschiessenInGruppenphase) return false;

  // A forfeit's award is composed from the season's `forfeit_ergebnis`, which a grandfathered season may hold level, so a
  // kept shoot-out would credit the club the forfeit goes against.
  if (isForfeit(sonderereignis)) return false;

  const tore1 = team1?.tore ?? null;
  const tore2 = team2?.tore ?? null;
  return tore1 !== null && tore2 !== null && tore1 === tore2;
}

/**
 * Whether a match that takes a shoot-out is saved only with one: a group match is, unless an event such as an abandonment
 * ended it.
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
