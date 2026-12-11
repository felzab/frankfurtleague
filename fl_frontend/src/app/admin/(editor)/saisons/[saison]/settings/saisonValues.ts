import { dayOf } from "@/core/format";

import type { CalendarDay } from "@/core/format";
import type { FLSaisonAdmin } from "@/core/generated/client/types";

export type SaisonValues = {
  start_date: CalendarDay | null;
  end_date: CalendarDay | null;
  "rules.win_points": string;
  "rules.draw_points": string;
  "rules.loss_points": string;
  "rules.elfmeterschiessen_win_points": string;
  /** The switch's own, since the write holds a season with draws as one without shoot-out points. */
  unentschiedenAllowed: boolean;
  "rules.tiebreak_order": string;
  "rules.number_of_gruppen": string;
  "rules.teams_per_gruppe": string;
  "rules.qualifiers_per_gruppe": string;
  "rules.max_kader_size": string;
  "rules.allowed_stufen": readonly string[];
  "rules.forfeit_ergebnis.sieger_tore": string;
  "rules.forfeit_ergebnis.verlierer_tore": string;
  "bewerbung.start": CalendarDay | null;
  "bewerbung.end": CalendarDay | null;
  bewerbungPaused: boolean;
  "registrierung.end": CalendarDay | null;
  registrierungPaused: boolean;
};

export function valuesOf(saison: FLSaisonAdmin): SaisonValues {
  const { rules } = saison;
  return {
    start_date: dayOf(saison.start_date),
    end_date: dayOf(saison.end_date),
    "rules.win_points": String(rules.win_points),
    "rules.draw_points": String(rules.draw_points),
    "rules.loss_points": String(rules.loss_points),
    "rules.elfmeterschiessen_win_points": rules.elfmeterschiessen_win_points === null ? "" : String(rules.elfmeterschiessen_win_points),
    unentschiedenAllowed: rules.elfmeterschiessen_win_points === null,
    "rules.tiebreak_order": rules.tiebreak_order,
    "rules.number_of_gruppen": String(rules.number_of_gruppen),
    "rules.teams_per_gruppe": String(rules.teams_per_gruppe),
    "rules.qualifiers_per_gruppe": String(rules.qualifiers_per_gruppe),
    "rules.max_kader_size": String(rules.max_kader_size),
    "rules.allowed_stufen": rules.allowed_stufen,
    "rules.forfeit_ergebnis.sieger_tore": String(rules.forfeit_ergebnis.sieger_tore),
    "rules.forfeit_ergebnis.verlierer_tore": String(rules.forfeit_ergebnis.verlierer_tore),
    "bewerbung.start": dayOf(saison.bewerbung?.start ?? null),
    "bewerbung.end": dayOf(saison.bewerbung?.end ?? null),
    // `open` is the form's own flag: false pauses it.
    bewerbungPaused: saison.bewerbung === null ? false : !saison.bewerbung.open,
    "registrierung.end": dayOf(saison.registrierung?.end ?? null),
    // `open` is the link's own flag: false pauses it.
    registrierungPaused: saison.registrierung === null ? false : !saison.registrierung.open,
  };
}

type Judged = Readonly<
  Pick<Record<keyof SaisonValues, unknown>, "bewerbung.start" | "bewerbung.end" | "unentschiedenAllowed" | "rules.elfmeterschiessen_win_points">
>;

const isEmpty = (value: unknown) => value === null || value === "";

/**
 * A window with neither day is none, and a season without draws needs its shoot-out's points; the editor's draft holds
 * the values the save judges, so the browser asks the same.
 */
export function requiredOf(values: Judged): readonly (keyof Judged)[] {
  const start = values["bewerbung.start"];
  const end = values["bewerbung.end"];
  const window = isEmpty(start) === isEmpty(end) ? [] : isEmpty(start) ? (["bewerbung.start"] as const) : (["bewerbung.end"] as const);
  const elfmeterschiessen =
    values.unentschiedenAllowed === false && isEmpty(values["rules.elfmeterschiessen_win_points"])
      ? (["rules.elfmeterschiessen_win_points"] as const)
      : [];
  return [...window, ...elfmeterschiessen];
}
