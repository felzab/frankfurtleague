import { dayOf, timeOf } from "@/core/format";

import { admitsElfmeterschiessen, isForfeit, needsElfmeterschiessen } from "./ergebnis";

import type { CalendarDay, TimeOfDay } from "@/core/format";
import type { FLSaisonPhase, FLSpielJoinedAdmin } from "@/core/generated/client/types";

/**
 * The referee field's entry for a booking naming nobody, which a played match keeps with its fee once its referee was
 * erased: a combo box's choice is a string, and the write takes this one as a null referee.
 */
export const NOBODY = "nobody";

/**
 * What the match editor's fields hold, a figure as the text typed and the Sonderereignis' choice as `""` for „Keines“,
 * which the save reads as no event.
 */
export type SpielValues = {
  team1: string | null;
  team2: string | null;
  date: CalendarDay | null;
  time: TimeOfDay | null;
  spielort: string | null;
  mietpreis: string;
  schiedsrichter: string | null;
  payment: string;
  hasErgebnis: boolean;
  tore1: string;
  tore2: string;
  elfmeterschiessen1: string;
  elfmeterschiessen2: string;
  sonderereignis: string;
};

/** An event after which the match carries no result at all, which the write refuses goals beside. */
export const takesNoErgebnis = (sonderereignis: string | null) => sonderereignis === "ausgefallen" || sonderereignis === "annulliert";

/** A figure as a box holds it, the text typed, or as the save reads it, a number; empty as `""` or `null`. */
type Figure = string | number | null;

/** The match's values `requiredOf` judges, a figure as typed or as read, no event as `null` or `""`. */
export type RequiredValues = Pick<SpielValues, "team1" | "team2" | "spielort" | "schiedsrichter" | "hasErgebnis"> & {
  readonly [Box in "mietpreis" | "payment" | "tore1" | "tore2" | "elfmeterschiessen1" | "elfmeterschiessen2"]: Figure;
} & { readonly sonderereignis: string | null };

const isBlank = (value: Figure) => value === null || value === "";

/**
 * What of a result these values carry: whether the match takes one, which neither a forfeit, whose goals the write
 * composes, nor a match called off or annulled does, whether it holds one, and whether that one takes a shoot-out.
 */
export function ergebnisOf(values: RequiredValues, saisonPhase: FLSaisonPhase, elfmeterschiessenInGruppenphase: boolean) {
  const { sonderereignis } = values;
  const takesErgebnis = !isForfeit(sonderereignis) && !takesNoErgebnis(sonderereignis);
  const scored = takesErgebnis && values.hasErgebnis;
  const sideOf = (team: string | null, tore: Figure) => (team === null ? null : { tore: scored && !isBlank(tore) ? Number(tore) : null });
  const [team1, team2] = [sideOf(values.team1, values.tore1), sideOf(values.team2, values.tore2)];
  // One typed before the goals moved off level is dropped, as the write drops it.
  const takesElfmeterschiessen = admitsElfmeterschiessen(saisonPhase, elfmeterschiessenInGruppenphase, team1, team2, sonderereignis);
  return { takesErgebnis, scored, takesElfmeterschiessen };
}

/**
 * The empty boxes a save needs filled, judged on the fixture's values with the editor's changes over them, which the
 * editor's draft holds too, so the browser's pass asks the same as the save.
 */
export function requiredOf(
  values: RequiredValues,
  saisonPhase: FLSaisonPhase,
  elfmeterschiessenInGruppenphase: boolean,
): readonly (keyof RequiredValues)[] {
  const { scored, takesElfmeterschiessen } = ergebnisOf(values, saisonPhase, elfmeterschiessenInGruppenphase);
  const elfmeterschiessenNeeded =
    takesElfmeterschiessen &&
    (needsElfmeterschiessen(saisonPhase) || !isBlank(values.elfmeterschiessen1) || !isBlank(values.elfmeterschiessen2));
  const needed: readonly [keyof RequiredValues, boolean][] = [
    ["mietpreis", values.spielort !== null && isBlank(values.mietpreis)],
    ["payment", values.schiedsrichter !== null && isBlank(values.payment)],
    ["tore1", scored && isBlank(values.tore1)],
    ["tore2", scored && isBlank(values.tore2)],
    ["elfmeterschiessen1", elfmeterschiessenNeeded && isBlank(values.elfmeterschiessen1)],
    ["elfmeterschiessen2", elfmeterschiessenNeeded && isBlank(values.elfmeterschiessen2)],
  ];
  return needed.flatMap(([box, empty]) => (empty ? [box] : []));
}

/** The report's proposed result as „Übernehmen“ carries it into the fields, and the report's version it stamps. */
export type ErgebnisVorschlag = { version: number; values: Partial<SpielValues> };

/** Whether these values still hold the proposed result, every field it sets at the value it sets. */
const holdsErgebnisVorschlag = (ergebnisVorschlag: ErgebnisVorschlag | null, values: SpielValues) =>
  ergebnisVorschlag !== null && Object.entries(ergebnisVorschlag.values).every(([key, value]) => values[key as keyof SpielValues] === value);

/**
 * The report's version a save stamps adopted: only once „Übernehmen“ was pressed, and only while the values the save
 * stores still hold its proposed result, so a result changed after it is never recorded as the report's; else none.
 */
export const adoptsBerichtOf = (ergebnisVorschlag: ErgebnisVorschlag | null, pressed: boolean, saved: SpielValues): number | null =>
  pressed && ergebnisVorschlag !== null && holdsErgebnisVorschlag(ergebnisVorschlag, saved) ? ergebnisVorschlag.version : null;

const figure = (value: number | null | undefined) => (value === null || value === undefined ? "" : String(value));

/**
 * A forfeit's goals are the award the write composed, never a result anyone entered, so its result control rests
 * unticked.
 */
export function valuesOf(spiel: FLSpielJoinedAdmin): SpielValues {
  const hasErgebnis = spiel.ergebnis !== null && !isForfeit(spiel.sonderereignis);
  return {
    team1: spiel.team1?.team_id ?? null,
    team2: spiel.team2?.team_id ?? null,
    date: dayOf(spiel.date),
    time: timeOf(spiel.time),
    spielort: spiel.spielort?.spielort_id ?? null,
    mietpreis: figure(spiel.spielort?.mietpreis),
    schiedsrichter: spiel.schiedsrichter === null ? null : (spiel.schiedsrichter.schiedsrichter_id ?? NOBODY),
    payment: figure(spiel.schiedsrichter?.payment),
    hasErgebnis,
    tore1: hasErgebnis ? figure(spiel.team1?.tore) : "",
    tore2: hasErgebnis ? figure(spiel.team2?.tore) : "",
    elfmeterschiessen1: figure(spiel.elfmeterschiessen?.team1),
    elfmeterschiessen2: figure(spiel.elfmeterschiessen?.team2),
    sonderereignis: spiel.sonderereignis ?? "",
  };
}
