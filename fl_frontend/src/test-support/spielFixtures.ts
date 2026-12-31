import type { FLSaisonFrameResponse, FLSpielJoined } from "@/core/generated/client/types";

/** One side of a match as every read serves it: a club of group A still in its season, and no goals recorded. */
export const side = <Fields extends object>(team_id: string, name: string, fields: Fields = {} as Fields) => ({
  team_id,
  name,
  shorthand: name.slice(0, 3).toUpperCase(),
  gruppe: "A" as const,
  logo_id: null,
  exited: null,
  tore: null,
  ...fields,
});

/** A group match of season 2027 as every read serves it, nothing fixed or decided about it; a suite spreads it and sets what it is about. */
export const SPIEL = {
  id: "64b000000000000000000001",
  saison_id: "2027",
  saison_phase: "gruppenphase",
  spiel_nr: 1,
  spieltag_id: "64b000000000000000000002",
  date: null,
  time: null,
  ergebnis: null,
  elfmeterschiessen: null,
  sonderereignis: null,
  ansetzung_confirmed: null,
  for_third_place: false,
  spielort: null,
  schiedsrichter: null,
  team1: side("64b000000000000000000003", "Ahorn"),
  team2: side("64b000000000000000000004", "Eiche"),
  team1_quelle: null,
  team2_quelle: null,
} as const satisfies FLSpielJoined;

/** The seasons as the public pages read them while 2027 runs. */
export const FRAME_2027 = {
  saisons: [{ id: "2027", start_date: "2026-09-01", end_date: "2027-06-30", status: "active" }],
  active_saison_id: "2027",
  oldest_kept_saison_id: "2026",
} satisfies FLSaisonFrameResponse;
