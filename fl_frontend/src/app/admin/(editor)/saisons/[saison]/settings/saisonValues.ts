import { dayOf } from "@/core/format";

import type { CalendarDay } from "@/core/format";
import type { FLSaisonAdmin, FLSaisonPoints } from "@/core/generated/client/types";

export type SaisonValues = {
  start_date: CalendarDay | null;
  end_date: CalendarDay | null;
  /** The switch's: how a level group match ends, which decides the points' boxes. */
  "rules.points.kind": FLSaisonPoints["kind"];
  "rules.points.win_points": string;
  "rules.points.draw_points": string;
  "rules.points.elfmeterschiessen_win_points": string;
  "rules.points.elfmeterschiessen_loss_points": string;
  "rules.points.loss_points": string;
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

/** The points' boxes only one kind of season holds, which the switch shows with it. */
export const POINTS_OF_KIND = {
  unentschieden: ["rules.points.draw_points"],
  elfmeterschiessen: ["rules.points.elfmeterschiessen_win_points", "rules.points.elfmeterschiessen_loss_points"],
} as const satisfies Record<FLSaisonPoints["kind"], readonly (keyof SaisonValues)[]>;

/** A worth as its box holds it, empty where the season's kind holds none. */
const worth = (value: number | undefined) => (value === undefined ? "" : String(value));

export function valuesOf(saison: FLSaisonAdmin): SaisonValues {
  const { rules } = saison;
  const { points } = rules;
  return {
    start_date: dayOf(saison.start_date),
    end_date: dayOf(saison.end_date),
    "rules.points.kind": points.kind,
    "rules.points.win_points": String(points.win_points),
    "rules.points.draw_points": worth(points.kind === "unentschieden" ? points.draw_points : undefined),
    "rules.points.elfmeterschiessen_win_points": worth(points.kind === "elfmeterschiessen" ? points.elfmeterschiessen_win_points : undefined),
    "rules.points.elfmeterschiessen_loss_points": worth(points.kind === "elfmeterschiessen" ? points.elfmeterschiessen_loss_points : undefined),
    "rules.points.loss_points": String(points.loss_points),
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

type KindBox = (typeof POINTS_OF_KIND)[FLSaisonPoints["kind"]][number];

type Judged = Readonly<Pick<Record<keyof SaisonValues, unknown>, "bewerbung.start" | "bewerbung.end" | "rules.points.kind" | KindBox>>;

const isEmpty = (value: unknown) => value === null || value === "";

/**
 * A window with neither day is none, and the kind of season the switch shows needs its own points, which a season of
 * the other kind holds none of; the editor's draft holds the values the save judges, so the browser asks the same.
 */
export function requiredOf(values: Judged): readonly (keyof Judged)[] {
  const start = values["bewerbung.start"];
  const end = values["bewerbung.end"];
  const window = isEmpty(start) === isEmpty(end) ? [] : isEmpty(start) ? (["bewerbung.start"] as const) : (["bewerbung.end"] as const);
  const kind = values["rules.points.kind"] === "unentschieden" ? "unentschieden" : "elfmeterschiessen";
  return [...window, ...POINTS_OF_KIND[kind].filter((box) => isEmpty(values[box]))];
}
