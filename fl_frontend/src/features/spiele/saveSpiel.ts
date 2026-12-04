"use server";

import { z } from "zod";

import { action, blankIsNull, fault, numberBox } from "@/core/action";
import { ADMIN_COPY } from "@/core/copy/admin";
import { COPY } from "@/core/copy/shared";
import { refusedAs } from "@/core/errors";
import { spielePatchSpiel } from "@/core/generated/client/sdk";
import { SpielePatchSpielBody, SpielePatchSpielParams } from "@/core/generated/zod/inputs";
import { mailToFacts } from "@/core/mailToFacts";

import { admitsElfmeterschiessen, isNoShow } from "./ergebnis";
import { getAdminSpiel } from "./queries";
import { NOBODY, requiredOf, takesNoErgebnis, valuesOf } from "./spielValues";

import type { LaneAnswer, SaveQuestion } from "@/core/action";
import type {
  Code,
  FLPatchSpielDataPayload,
  FLPatchSpielDataResponse,
  FLSpielJoinedAdmin,
  FLSpielVoidedErgebnis,
} from "@/core/generated/client/types";

const { shape } = SpielePatchSpielBody;
const [spielortShape] = shape.spielort.options;
const [schiedsrichterShape] = shape.schiedsrichter.options;
const [teamShape] = shape.team1.options;
const [elfmeterschiessenShape] = shape.elfmeterschiessen.options;

/** A figure's box, which the editor may leave empty: no figure where the stored fixture holds none. */
const figure = (rule: z.ZodType<number>) => numberBox(z.union([rule, z.null()]));

const SaveSpiel = z.object({
  id: SpielePatchSpielParams.shape.spiel_id,
  version: shape.version,
  // The report's version the result was carried over from by „Übernehmen“, which the save stamps adopted.
  adoptsBericht: z.union([z.int().min(1), z.null()]),
  // The token of the question the person confirmed, naming what they confirmed the save would delete.
  confirm: z.string().optional(),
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
      note: shape.note,
    })
    .partial(),
});

type Save = z.output<typeof SaveSpiel>;
type Changes = Save["changes"];

/** A figure as the stored fixture holds it, or the one the box now holds. */
const storedFigure = (text: string) => (text === "" ? null : Number(text));

/** The fixture with the editor's changes over it, every field it leaves sent as stored, since the write replaces the whole fixture. */
function payloadOf(saved: FLSpielJoinedAdmin, changes: Changes): Omit<FLPatchSpielDataPayload, "version"> | LaneAnswer<never> {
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
  const required = requiredOf({ ...merged, tore1, tore2, elfmeterschiessen1, elfmeterschiessen2, sonderereignis }, saved.saison_phase);
  if (required.length > 0) return { ok: false, faults: required.map((box) => fault(`changes.${box}`, "required")) };

  // A no-show's goals are the award the write composes, and a match called off or annulled takes none.
  const scored = hasErgebnis && !isNoShow(sonderereignis) && !takesNoErgebnis(sonderereignis);
  const sideOf = (team: string | null, tore: number | null) => (team === null ? null : { team_id: team, tore: scored ? tore : null });
  const team1 = sideOf(merged.team1, tore1);
  const team2 = sideOf(merged.team2, tore2);
  // A shoot-out typed before the goals moved off level is dropped, as the write drops it.
  const takesElfmeterschiessen = admitsElfmeterschiessen(saved.saison_phase, team1, team2, sonderereignis);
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
    note: changes.note === undefined ? stored.note : changes.note,
  };
}

/** The other fixtures a write moved or would move, each once, in their numbers' order. */
const numbersOf = (numbers: readonly number[]) => [...new Set(numbers)].toSorted((first, second) => first - second);

/** The fixture as stored, read for the fields the editor does not show, which the wholesale write sends as stored. */
async function sending(id: string, changes: Changes): Promise<LaneAnswer<never> | Omit<FLPatchSpielDataPayload, "version">> {
  const read = await getAdminSpiel(id);
  return read === null ? { ok: false, reason: COPY.shared.failure.stale } : payloadOf(read.spiel, changes);
}

/**
 * The question a save asks before it deletes a later match's result, `null` where it deletes none, its token naming each
 * result's value and the „E-Mail an“ fact as shown, so a confirmation covers exactly what it was shown.
 */
function questionOf(report: FLPatchSpielDataResponse): SaveQuestion | null {
  const voided = report.voided_ergebnisse;
  if (voided.length === 0) return null;
  const mailed = mailToFacts((report.recipients ?? []).map(({ name }) => name));
  return {
    subject: COPY.spielplan.ergebnis,
    consequence: ADMIN_COPY.spiel.voids(numbersOf(voided.map(({ spiel_nr }) => spiel_nr))),
    ...(mailed.length === 0 ? {} : { facts: mailed }),
    confirm: JSON.stringify({ voided, mailed }),
  };
}

const VOIDED_STALE: ReadonlySet<Code> = new Set<Code>(["voided_results_stale"]);

/** Whether the write refused to delete a later result it was not named, a bare code naming none of them. */
const refusedToDelete = (failed: unknown): boolean => refusedAs(failed, VOIDED_STALE);

/**
 * Saves the match editor's changes, answering the fixture's new version, which the editor takes as its own. The
 * version sent is the one the editor was read at: where the fixture has changed since, the write refuses the save as
 * stale (`version_stale`) rather than writing over it. A result carried over from the report stamps it adopted.
 *
 * A first press sends the write naming no result to delete, so a save deleting none lands at once. The write refuses in
 * its own transaction to delete a later match's result it was not named, on the server, so no ordering of presses and
 * no failed or unfinished check on the page lets a deletion through unasked; its refusal names none, so only then is
 * the write's own dry run asked, to word the question. A press confirming a question asks the dry run afresh and
 * writes only while the question's token still names exactly what it finds, or while it finds nothing to delete,
 * naming those results to the write; a write refused even so, by a result entered after that dry run, asks again from
 * one more. So the write is the gate and the dry run only words its question. A dry run the write refuses is that
 * refusal, answered as the write's would be. A refused write whose dry run then finds nothing to delete answers the
 * stale-page line, the result it refused gone since.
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
  examples: { "changes.mietpreis": COPY.shared.field.exampleDigits },
  run: async ({ id, version, adoptsBericht, changes, confirm }): Promise<LaneAnswer<number>> => {
    const payload = await sending(id, changes);
    if ("ok" in payload) return payload;
    const sent = { ...payload, version };

    // A confirmed press is judged against a fresh dry run, the token covering the mails as well, which the write's
    // refusal does not judge: written with the results the token names, a party added since would be mailed unasked.
    let voided: FLSpielVoidedErgebnis[] = [];
    if (confirm !== undefined) {
      const report = await spielePatchSpiel(id, sent, { dry_run: true });
      const question = questionOf(report);
      if (question !== null && question.confirm !== confirm) return { ok: false, ask: question };
      voided = report.voided_ergebnisse;
    }

    let written: FLPatchSpielDataResponse;
    try {
      // The write deletes only the results named, refusing where its own transaction finds others to delete.
      written = await spielePatchSpiel(
        id,
        { ...sent, voided_ergebnisse: voided },
        adoptsBericht === null ? undefined : { adopts_bericht: adoptsBericht },
      );
    } catch (failed) {
      if (!refusedToDelete(failed)) throw failed;
      const question = questionOf(await spielePatchSpiel(id, sent, { dry_run: true }));
      // The result the write refused to delete gone since, a race between two writes: a second press saves.
      return question === null ? { ok: false, reason: COPY.shared.failure.stale } : { ok: false, ask: question };
    }

    // The other fixtures the write changed: a later round's occupant or result, or a side it released on the same Spieltag.
    const value = written.version;
    const changed = numbersOf([...written.advanced_to, ...written.released_sides]);
    return changed.length === 0 ? { ok: true, value } : { ok: true, value, note: ADMIN_COPY.spiel.alsoChanged(changed) };
  },
});
