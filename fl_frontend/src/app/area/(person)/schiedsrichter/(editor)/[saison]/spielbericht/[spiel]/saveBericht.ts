"use server";

import { z } from "zod";

import { action, blankIsNull, fault, numberBox } from "@/core/action";
import { AREA_COPY } from "@/core/copy/area";
import { COPY } from "@/core/copy/shared";
import { spielberichtePutSpielberichtBericht } from "@/core/generated/client/sdk";
import {
  SpielberichtePutSpielberichtBerichtBody,
  spielberichtePutSpielberichtBerichtBodyBerichtCardsMax,
  spielberichtePutSpielberichtBerichtBodyBerichtScorersMax,
  SpielberichtePutSpielberichtBerichtParams,
} from "@/core/generated/zod/inputs";
import { getOwnSpielbericht } from "@/features/spielberichte/queries";
import { admitsElfmeterschiessen } from "@/features/spiele/ergebnis";

import { counted, requiredOf, UNKNOWN_SPIELER, valuesOf } from "./berichtValues";

import type { Fault, LaneAnswer } from "@/core/action";
import type { FLSpielberichtBerichtPayload, FLSpielberichtSchiedsrichterResponse } from "@/core/generated/client/types";

const { bericht, version } = SpielberichtePutSpielberichtBerichtBody.shape;
const { ergebnis_vorschlag: vorschlag, remarks } = bericht.shape;
const [elfmeterschiessenShape] = vorschlag.shape.elfmeterschiessen.options;
const scorer = bericht.shape.scorers.element.shape;
const card = bericht.shape.cards.element.shape;
const [namedScorer] = scorer.spieler_id.options;
const [namedCarded] = card.spieler_id.options;
/** The Sonderereignis as its box holds it, „Keines“ being the empty entry. */
const Event = blankIsNull(vorschlag.shape.sonderereignis);

/** „Anonym“ stands for the null player of a goal stored without one, so a row's own `null` is no choice yet. */
const Goal = z.object({
  side: blankIsNull(scorer.side),
  spieler_id: blankIsNull(z.union([namedScorer, z.literal(UNKNOWN_SPIELER)])),
  minute: scorer.minute,
  eigentor: scorer.eigentor,
});

const Card = z.object({
  side: blankIsNull(card.side),
  spieler_id: blankIsNull(z.union([namedCarded, z.literal(UNKNOWN_SPIELER)])),
  minute: card.minute,
  colour: blankIsNull(card.colour),
});

// Read-only, as the form's lists are: a list arrives whole and is never changed in place.
const Tore = z.array(Goal).max(spielberichtePutSpielberichtBerichtBodyBerichtScorersMax).readonly();
const Cards = z.array(Card).max(spielberichtePutSpielberichtBerichtBodyBerichtCardsMax).readonly();

const SaveBericht = z.object({
  id: SpielberichtePutSpielberichtBerichtParams.shape.spiel_id,
  // The report's version as the form read it, `null` where it read none.
  version,
  changes: z
    .object({
      sonderereignis: Event,
      elfmeterschiessen1: numberBox(z.union([elfmeterschiessenShape.shape.team1, z.null()])),
      elfmeterschiessen2: numberBox(z.union([elfmeterschiessenShape.shape.team2, z.null()])),
      scorers: Tore,
      cards: Cards,
      remarks: blankIsNull(remarks),
    })
    .partial(),
});

type Changes = z.output<typeof SaveBericht>["changes"];

/**
 * A list left as it was read is held to the rows' rules too, since a row whose player its side's new club took out
 * holds none, which reads „Pflichtfeld“ on that row's box.
 */
function storedRows<Row>(schema: z.ZodType<readonly Row[]>, rows: unknown, name: "scorers" | "cards", faults: Fault[]): readonly Row[] {
  const parsed = schema.safeParse(rows);
  if (parsed.success) return parsed.data;
  for (const issue of parsed.error.issues) faults.push(fault(["changes", name, ...issue.path].join("."), "required"));
  return [];
}

/** The places of the goals naming nobody. */
const namelessOf = (goals: readonly { spieler_id: string | null }[]) =>
  goals.flatMap((goal, place) => (goal.spieler_id === UNKNOWN_SPIELER ? [place] : []));

/**
 * Every field the form did not change is sent as the form opened at it, since the write replaces the whole block; a
 * shoot-out typed before the goals moved off level is dropped, as the write would refuse it.
 */
function payloadOf(read: FLSpielberichtSchiedsrichterResponse, changes: Changes): FLSpielberichtBerichtPayload | LaneAnswer<never> {
  const stored = read.bericht;
  const shown = valuesOf(read);
  const faults: Fault[] = [];

  const sonderereignis = changes.sonderereignis === undefined ? Event.parse(shown.sonderereignis) : changes.sonderereignis;
  const tore = changes.scorers ?? storedRows(Tore, shown.scorers, "scorers", faults);
  // Judged here and not by `Goal`, since only the stored report says how many goals may name nobody, as the write counts them.
  for (const place of namelessOf(tore).slice(namelessOf(shown.scorers).length)) {
    faults.push(fault(`changes.scorers.${place}.spieler_id`, "required"));
  }
  const cardRows = changes.cards ?? storedRows(Cards, shown.cards, "cards", faults);
  const storedElfmeterschiessen = stored?.ergebnis_vorschlag.elfmeterschiessen ?? null;
  const elfmeterschiessen1 = changes.elfmeterschiessen1 === undefined ? (storedElfmeterschiessen?.team1 ?? null) : changes.elfmeterschiessen1;
  const elfmeterschiessen2 = changes.elfmeterschiessen2 === undefined ? (storedElfmeterschiessen?.team2 ?? null) : changes.elfmeterschiessen2;

  const phase = read.spiel.saison_phase;
  const elfmeterschiessenInGruppenphase = read.elfmeterschiessen_in_gruppenphase;
  for (const box of requiredOf(
    { scorers: tore, elfmeterschiessen1, elfmeterschiessen2, sonderereignis },
    phase,
    elfmeterschiessenInGruppenphase,
  ))
    faults.push(fault(`changes.${box}`, "required"));
  if (faults.length > 0) return { ok: false, faults };

  const score = counted(tore);
  const takesElfmeterschiessen = admitsElfmeterschiessen(
    phase,
    elfmeterschiessenInGruppenphase,
    { tore: score.team1 },
    { tore: score.team2 },
    sonderereignis,
  );

  return {
    ergebnis_vorschlag: {
      sonderereignis,
      elfmeterschiessen:
        takesElfmeterschiessen && elfmeterschiessen1 !== null && elfmeterschiessen2 !== null
          ? { team1: elfmeterschiessen1, team2: elfmeterschiessen2 }
          : null,
    },
    // „Anonym“ is the null player the write reads as a player nobody named.
    scorers: tore.map((goal) => ({ ...goal, spieler_id: goal.spieler_id === UNKNOWN_SPIELER ? null : goal.spieler_id })),
    cards: cardRows.map((card) => ({ ...card, spieler_id: card.spieler_id === UNKNOWN_SPIELER ? null : card.spieler_id })),
    remarks: changes.remarks === undefined ? (stored?.remarks ?? null) : changes.remarks,
  };
}

/**
 * The version sent is the one the form read, so a report changed since, an administrator's adoption among it, is refused
 * as stale rather than replaced unseen.
 */
export const saveBericht = action({
  lane: "person",
  // The write authorises the booked referee in its own transaction.
  claim: "record",
  name: "saveBericht",
  input: SaveBericht,
  // The no-show's rule judges the whole block, so the backend names the block, which this form shows as the goals.
  paths: { bericht: "changes.scorers" },
  examples: {
    "changes.scorers.*.minute": AREA_COPY.schiedsrichter.spielbericht.minuteExample,
    "changes.cards.*.minute": AREA_COPY.schiedsrichter.spielbericht.minuteExample,
  },
  run: async ({ id, version: read, changes }): Promise<LaneAnswer<number>> => {
    const stands = await getOwnSpielbericht(id);
    if (stands === null) return { ok: false, reason: COPY.shared.failure.stale };
    const payload = payloadOf(stands, changes);
    if ("ok" in payload) return payload;

    const written = await spielberichtePutSpielberichtBericht(id, { version: read, bericht: payload });
    return { ok: true, value: written.version };
  },
});
