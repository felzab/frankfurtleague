import { FLSpielberichtSonderereignis } from "@/core/generated/client/types";
import { admitsElfmeterschiessen, creditedSide, needsElfmeterschiessen } from "@/features/spiele/ergebnis";

import type { FLCardColour, FLSaisonPhase, FLSpielberichtSchiedsrichterResponse, FLSpielSide } from "@/core/generated/client/types";

/**
 * A player nobody can name, the null player of the write; a row's `null` is a player not yet chosen, which the form
 * refuses.
 */
export const UNKNOWN_SPIELER = "unknown";

/** One goal as its row holds it: a new row's side and player are `null` until chosen, so no goal is credited by default. */
export type Goal = { side: FLSpielSide | null; spieler_id: string | null; minute: string; eigentor: boolean };

/** One card as its row holds it, its side, player and colour `null` until chosen. */
export type Card = { side: FLSpielSide | null; spieler_id: string | null; minute: string; colour: FLCardColour | null };

/** The Sonderereignis is `""` for „Keines“, and the goals' counts are no field, since the write counts them from the goals. */
export type BerichtValues = {
  sonderereignis: string;
  elfmeterschiessen1: string;
  elfmeterschiessen2: string;
  scorers: ReadonlyArray<Goal>;
  cards: ReadonlyArray<Card>;
  remarks: string;
};

type Read = Pick<FLSpielberichtSchiedsrichterResponse, "bericht" | "kader" | "sides_changed" | "spiel">;

/** The events a referee may state, as the report's write publishes them: a match called off or struck out takes no report. */
const STATED_SONDEREREIGNISSE: ReadonlyArray<string> = Object.values(FLSpielberichtSonderereignis);

/**
 * A first report opens at the event the league holds where the referee may state it; on a side fielding another club
 * since, a row naming a pupil outside its squad loses its player, whom the write would refuse there.
 */
export function valuesOf({ bericht, kader, sides_changed: changed, spiel }: Read): BerichtValues {
  if (bericht === null) {
    const held = spiel.sonderereignis;
    const sonderereignis = held !== null && STATED_SONDEREREIGNISSE.includes(held) ? held : "";
    return { sonderereignis, elfmeterschiessen1: "", elfmeterschiessen2: "", scorers: [], cards: [], remarks: "" };
  }
  const departed = (side: FLSpielSide, spielerId: string) =>
    changed.includes(side) && !kader[side].some((spieler) => spieler.spieler_id === spielerId);
  const { sonderereignis, elfmeterschiessen } = bericht.ergebnis_vorschlag;
  return {
    sonderereignis: sonderereignis ?? "",
    elfmeterschiessen1: elfmeterschiessen === null ? "" : String(elfmeterschiessen.team1),
    elfmeterschiessen2: elfmeterschiessen === null ? "" : String(elfmeterschiessen.team2),
    scorers: bericht.scorers.map(({ side, spieler_id: spielerId, minute, eigentor }) => ({
      side,
      spieler_id: spielerId === null ? UNKNOWN_SPIELER : departed(side, spielerId) ? null : spielerId,
      minute,
      eigentor,
    })),
    cards: bericht.cards.map(({ side, spieler_id: spielerId, minute, colour }) => ({
      side,
      spieler_id: spielerId === null ? UNKNOWN_SPIELER : departed(side, spielerId) ? null : spielerId,
      minute,
      colour,
    })),
    remarks: bericht.remarks ?? "",
  };
}

/** Each side's goals as the write counts them from the goals entered: a row whose side is not chosen counts for neither. */
export function counted(scorers: ReadonlyArray<{ side: FLSpielSide | null; eigentor: boolean }>): { team1: number; team2: number } {
  const score = { team1: 0, team2: 0 };
  for (const { side, eigentor } of scorers) {
    if (side !== null) score[creditedSide({ side, eigentor })] += 1;
  }
  return score;
}

/** A shoot-out's figure as a box holds it, the text typed, or as the save reads it, a number; empty as `""` or `null`. */
type Figure = string | number | null;

/** The report's values `requiredOf` judges, a figure as typed or as read, no event as `null` or `""`. */
export type RequiredValues = {
  readonly scorers: ReadonlyArray<{ side: FLSpielSide | null; eigentor: boolean }>;
  readonly elfmeterschiessen1: Figure;
  readonly elfmeterschiessen2: Figure;
  readonly sonderereignis: string | null;
};

const isBlank = (value: Figure) => value === null || value === "";

/** Whether the goals these values count take a shoot-out: one typed before they moved off level is dropped, as the write would refuse it. */
export function takesElfmeterschiessen(
  { scorers, sonderereignis }: Pick<RequiredValues, "scorers" | "sonderereignis">,
  saisonPhase: FLSaisonPhase,
  elfmeterschiessenInGruppenphase: boolean,
): boolean {
  const { team1, team2 } = counted(scorers);
  return admitsElfmeterschiessen(saisonPhase, elfmeterschiessenInGruppenphase, { tore: team1 }, { tore: team2 }, sonderereignis);
}

/**
 * Where the fixture takes a shoot-out, both its figures are required once either is typed or the write needs the pair;
 * the editor's draft holds the same values, so the browser's pass asks the same.
 */
export function requiredOf(
  values: RequiredValues,
  saisonPhase: FLSaisonPhase,
  elfmeterschiessenInGruppenphase: boolean,
): readonly ("elfmeterschiessen1" | "elfmeterschiessen2")[] {
  if (!takesElfmeterschiessen(values, saisonPhase, elfmeterschiessenInGruppenphase)) return [];
  const empty = (["elfmeterschiessen1", "elfmeterschiessen2"] as const).filter((box) => isBlank(values[box]));
  // An abandonment's result is the committee's to decide, so its report may propose one without a shoot-out.
  const needed = needsElfmeterschiessen(saisonPhase) && (values.sonderereignis === null || values.sonderereignis === "");
  return empty.length === 1 || needed ? empty : [];
}
