"use server";

import { z } from "zod";

import { action, blankIsNull, fault, numberBox } from "@/core/action";
import { now } from "@/core/clock";
import { ADMIN_COPY } from "@/core/copy/admin";
import { COPY } from "@/core/copy/shared";
import { refusedAs } from "@/core/errors";
import { dayIn, ERGEBNIS_SEPARATOR } from "@/core/format";
import { spielePatchSpiel } from "@/core/generated/client/sdk";
import { SpielePatchSpielBody, SpielePatchSpielParams } from "@/core/generated/zod/inputs";
import { sweepBehindTheResponse } from "@/features/spielbestaetigungen/sweep";

import { sidesOf } from "./blocks";
import { admitsElfmeterschiessen, isForfeit } from "./ergebnis";
import { getAdminSpiel } from "./queries";
import { NOBODY, requiredOf, takesNoErgebnis, valuesOf } from "./spielValues";

import type { LaneAnswer, SaveQuestion } from "@/core/action";
import type { Copy } from "@/core/copy";
import type {
  Code,
  FLPatchSpielDataPayload,
  FLPatchSpielDataResponse,
  FLSpieleAdminSingleResponse,
  FLSpielVoidedErgebnis,
} from "@/core/generated/client/types";

const { shape } = SpielePatchSpielBody;
const [spielortShape] = shape.spielort.options;
const [schiedsrichterShape] = shape.schiedsrichter.options;
const [teamShape] = shape.team1.options;
const [elfmeterschiessenShape] = shape.elfmeterschiessen.options;

/** A figure's box, which the editor may leave empty: no figure where the stored fixture holds none. */
const figure = (rule: z.ZodType<number>) => numberBox(z.union([rule, z.null()]));

const voidedShape = shape.voided_ergebnisse.unwrap();

/** A confirmed question's token read back as the later results it names, which the question wrote as JSON. */
const confirmed = z.codec(z.string(), voidedShape, {
  decode: (token, context) => {
    try {
      // Parsed by `voidedShape` once decoded.
      return JSON.parse(token) as z.input<typeof voidedShape>;
    } catch {
      context.issues.push({ code: "invalid_format", format: "json", input: token });
      return z.NEVER;
    }
  },
  encode: (voided) => JSON.stringify(voided),
});

const SaveSpiel = z.object({
  id: SpielePatchSpielParams.shape.spiel_id,
  version: shape.version,
  // The report's version the result was carried over from by „Übernehmen“, which the save stamps adopted.
  adoptsBericht: z.union([z.int(), z.null()]),
  // The version of the report the editor showed, which the save sets aside where the result it leaves differs.
  showsBericht: z.union([z.int(), z.null()]),
  // The token of the question the person confirmed, naming the later results they confirmed the save would delete.
  confirm: confirmed.optional(),
  changes: z
    .object({
      team1: z.union([teamShape.shape.team_id, z.null()]),
      team2: z.union([teamShape.shape.team_id, z.null()]),
      date: shape.date,
      time: shape.time,
      spielort: z.union([spielortShape.shape.spielort_id, z.null()]),
      mietpreis: figure(spielortShape.shape.mietpreis),
      // A referee's id, `NOBODY` for a booking naming nobody, or none.
      schiedsrichter: z.union([schiedsrichterShape.shape.schiedsrichter_id, z.literal(NOBODY)]),
      payment: figure(schiedsrichterShape.shape.payment),
      hasErgebnis: z.boolean(),
      tore1: figure(z.int().min(0)),
      tore2: figure(z.int().min(0)),
      elfmeterschiessen1: figure(elfmeterschiessenShape.shape.team1),
      elfmeterschiessen2: figure(elfmeterschiessenShape.shape.team2),
      sonderereignis: blankIsNull(shape.sonderereignis),
    })
    .partial(),
});

type Save = z.output<typeof SaveSpiel>;
type Changes = Save["changes"];

/** A figure as the stored fixture holds it, or the one the box now holds. */
const storedFigure = (text: string) => (text === "" ? null : Number(text));

/** The fixture with the editor's changes over it, every field it leaves sent as stored, since the write replaces the whole fixture. */
function payloadOf(read: FLSpieleAdminSingleResponse, changes: Changes): Omit<FLPatchSpielDataPayload, "version"> | LaneAnswer<never> {
  const { spiel: saved, elfmeterschiessen_in_gruppenphase: elfmeterschiessenInGruppenphase } = read;
  const stored = valuesOf(saved);

  const spielort = changes.spielort === undefined ? stored.spielort : changes.spielort;
  const mietpreis = changes.mietpreis === undefined ? storedFigure(stored.mietpreis) : changes.mietpreis;
  const schiedsrichter = changes.schiedsrichter === undefined ? stored.schiedsrichter : changes.schiedsrichter;
  const payment = changes.payment === undefined ? storedFigure(stored.payment) : changes.payment;
  const sonderereignis = changes.sonderereignis === undefined ? saved.sonderereignis : changes.sonderereignis;
  const hasErgebnis = changes.hasErgebnis ?? stored.hasErgebnis;
  const tore1 = changes.tore1 === undefined ? storedFigure(stored.tore1) : changes.tore1;
  const tore2 = changes.tore2 === undefined ? storedFigure(stored.tore2) : changes.tore2;
  const elfmeterschiessen1 = changes.elfmeterschiessen1 === undefined ? storedFigure(stored.elfmeterschiessen1) : changes.elfmeterschiessen1;
  const elfmeterschiessen2 = changes.elfmeterschiessen2 === undefined ? storedFigure(stored.elfmeterschiessen2) : changes.elfmeterschiessen2;

  const pickedOf = (side: "team1" | "team2") => {
    const picked = changes[side];
    return picked === undefined ? (saved[side]?.team_id ?? null) : picked;
  };
  const merged = { team1: pickedOf("team1"), team2: pickedOf("team2"), spielort, mietpreis, schiedsrichter, payment, hasErgebnis };
  const required = requiredOf(
    { ...merged, tore1, tore2, elfmeterschiessen1, elfmeterschiessen2, sonderereignis },
    saved.saison_phase,
    elfmeterschiessenInGruppenphase,
  );
  if (required.length > 0) return { ok: false, faults: required.map((box) => fault(`changes.${box}`, "required")) };

  // A forfeit's goals are the award the write composes, and a match called off or annulled takes none.
  const scored = hasErgebnis && !isForfeit(sonderereignis) && !takesNoErgebnis(sonderereignis);
  const sideOf = (team: string | null, tore: number | null) => (team === null ? null : { team_id: team, tore: scored ? tore : null });
  const team1 = sideOf(merged.team1, tore1);
  const team2 = sideOf(merged.team2, tore2);
  // A shoot-out typed before the goals moved off level is dropped, as the write drops it.
  const takesElfmeterschiessen = admitsElfmeterschiessen(saved.saison_phase, elfmeterschiessenInGruppenphase, team1, team2, sonderereignis);
  const elfmeterschiessen =
    !takesElfmeterschiessen || elfmeterschiessen1 === null || elfmeterschiessen2 === null
      ? null
      : { team1: elfmeterschiessen1, team2: elfmeterschiessen2 };

  return {
    date: changes.date === undefined ? stored.date : changes.date,
    time: changes.time === undefined ? stored.time : changes.time,
    spielort: spielort === null || mietpreis === null ? null : { spielort_id: spielort, mietpreis },
    schiedsrichter:
      schiedsrichter === null || payment === null ? null : { schiedsrichter_id: schiedsrichter === NOBODY ? null : schiedsrichter, payment },
    team1,
    team2,
    // A hand-picked club no longer follows the side's source: the resolution keeps a side with none as it stands.
    team1_quelle: changes.team1 === undefined ? saved.team1_quelle : null,
    team2_quelle: changes.team2 === undefined ? saved.team2_quelle : null,
    elfmeterschiessen,
    sonderereignis,
  };
}

/** The other fixtures a write moved or would move, each once, in their numbers' order. */
const numbersOf = (numbers: readonly number[]) => [...new Set(numbers)].toSorted((first, second) => first - second);

/** The result a save deletes, as a match's row shows one; a no-show alone, which only a hand edit stores, as a dash. */
function lostOf({ voided_ergebnis, voided_elfmeterschiessen }: FLSpielVoidedErgebnis): Copy {
  if (voided_ergebnis === null) return COPY.shared.noValue;
  // „3:1“, as the backend writes it from each side's goals.
  const [team1 = 0, team2 = 0] = voided_ergebnis.split(ERGEBNIS_SEPARATOR).map(Number);
  return COPY.spielplan.score({ team1, team2 }, voided_elfmeterschiessen);
}

/**
 * The question a save asks before it deletes a later match's result, one row for each such match by its two sides, as
 * the „Spiele“ list shows it, with the result it loses. Its token names each result's value as shown, so a confirmation
 * covers exactly what it was shown. `null` where the save deletes none, or where a match it names is gone since.
 */
async function questionOf(report: FLPatchSpielDataResponse): Promise<SaveQuestion | null> {
  const voided = report.voided_ergebnisse;
  if (voided.length === 0) return null;
  const rows = await Promise.all(
    voided.map(async (result) => {
      const read = await getAdminSpiel(result.spiel_id);
      if (read === null) return null;
      const { team1, team2 } = sidesOf(read.spiel);
      return { label: COPY.page.spiel(team1.name, team2.name), value: lostOf(result) };
    }),
  );
  const facts = rows.filter((row) => row !== null);
  if (facts.length < voided.length) return null;
  return {
    subject: COPY.spielplan.ergebnis,
    consequence: ADMIN_COPY.spiel.voids(voided.length),
    facts,
    confirm: confirmed.encode(voided),
  };
}

const VOIDED_STALE: ReadonlySet<Code> = new Set<Code>(["voided_results_stale"]);

/** Whether the write refused to delete a later result it was not named, a bare code naming none of them. */
const refusedToDelete = (failed: unknown): boolean => refusedAs(failed, VOIDED_STALE);

/**
 * Saves the match editor's changes, answering the fixture's new version, which the editor takes as its own. The
 * version sent is the one the editor was read at: where the fixture has changed since, the write refuses the save as
 * stale (`version_stale`) rather than writing over it. A result carried over from the report stamps it adopted, and
 * one unlike the report it showed sets that report aside.
 *
 * A first press sends the write naming no result to delete, so a save deleting none lands at once. The write refuses in
 * its own transaction to delete a later match's result it was not named, on the server, so no ordering of presses and
 * no failed or unfinished check on the page lets a deletion through unasked; its refusal names none, so only then is
 * the write's own dry run asked, to word the question. A press confirming a question names to the write the results
 * its token names, and a write refused even so, by a result entered, changed or removed since the question, asks again
 * from one more dry run. So the write is the gate and the dry run only words its question. A dry run the write refuses
 * is that refusal, answered as the write's would be. A refused write whose dry run then finds nothing to delete, or names
 * a match the read for the question's rows no longer finds, answers the stale-page line, what it refused gone since.
 */
export const saveSpiel = action({
  lane: "admin",
  name: "saveSpiel",
  input: SaveSpiel,
  // The write nests each resource's id under its booking or its side, where the editor's box is the choice alone.
  paths: {
    "spielort.spielort_id": "changes.spielort",
    "schiedsrichter.schiedsrichter_id": "changes.schiedsrichter",
    "team1.team_id": "changes.team1",
    "team2.team_id": "changes.team2",
  },
  run: async ({ id, version, adoptsBericht, showsBericht, changes, confirm }): Promise<LaneAnswer<number>> => {
    // Read for the fields the editor does not show, which the wholesale write sends as stored.
    const read = await getAdminSpiel(id);
    if (read === null) return { ok: false, reason: COPY.shared.failure.stale };
    const payload = payloadOf(read, changes);
    if ("ok" in payload) return payload;
    const sent = { ...payload, version };

    let written: FLPatchSpielDataResponse;
    try {
      // The write deletes only the results named, refusing where its own transaction finds others to delete.
      written = await spielePatchSpiel(
        id,
        { ...sent, voided_ergebnisse: confirm ?? [] },
        {
          ...(adoptsBericht === null ? {} : { adopts_bericht: adoptsBericht }),
          ...(showsBericht === null ? {} : { shows_bericht: showsBericht }),
        },
      );
    } catch (failed) {
      if (!refusedToDelete(failed)) throw failed;
      const question = await questionOf(await spielePatchSpiel(id, sent, { dry_run: true }));
      // The result the write refused to delete, gone since another save deleted it: a second press saves, or asks again.
      return question === null ? { ok: false, reason: COPY.shared.failure.stale } : { ok: false, ask: question };
    }

    // The other fixtures the write changed: a later round's occupant or result, or a side it released on the same Spieltag.
    const value = written.version;
    const changed = numbersOf([...written.advanced_to, ...written.released_sides]);
    // On the day left or the day taken the kick-off may come before the hourly pass, which tells nobody of a slot gone by;
    // of the other fixtures the answer names no day.
    const today = dayIn(now());
    if (read.spiel.date === today || payload.date === today || changed.length > 0) sweepBehindTheResponse();

    return changed.length === 0 ? { ok: true, value } : { ok: true, value, note: ADMIN_COPY.spiel.alsoChanged(changed) };
  },
});
