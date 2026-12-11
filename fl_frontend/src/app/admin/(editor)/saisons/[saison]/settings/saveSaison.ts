"use server";

import { z } from "zod";

import { action, fault, numberBox } from "@/core/action";
import { COPY } from "@/core/copy/shared";
import { saisonsPatchSaison } from "@/core/generated/client/sdk";
import { SaisonsPatchSaisonBody, SaisonsPatchSaisonParams } from "@/core/generated/zod/inputs";
import { getAdminSaison } from "@/features/saisons/queries";

import { requiredOf } from "./saisonValues";

import type { LaneAnswer } from "@/core/action";
import type { FLPatchSaisonPayload, FLSaisonAdmin, FLSaisonPoints } from "@/core/generated/client/types";

const { shape } = SaisonsPatchSaisonBody;
const rules = shape.rules.shape;
const [unentschiedenShape, elfmeterschiessenShape] = rules.points.options;
const [bewerbungShape] = shape.bewerbung.options;
const [registrierungShape] = shape.registrierung.options;

/** Holds a box to the write's own rule, so a cleared date the season must hold is refused as required. */
const fromBox = <Box, Rule extends z.ZodType>(rule: Rule) => z.preprocess((value: Box) => value, rule);

const day = <Stored extends z.ZodType>(stored: Stored) => z.union([stored, z.null()]);

const SaveSaison = z.object({
  id: SaisonsPatchSaisonParams.shape.saison_id,
  version: shape.version,
  // Each box under the path the write names its field by, one key holding its dots, so a refusal of that path lands on
  // its box by the builder's own rule, a worth both kinds of season hold read off the first kind's; the two pauses are
  // the screen's, the write holding each window's `open`.
  changes: z
    .object({
      start_date: fromBox<string | null, typeof shape.start_date>(shape.start_date),
      end_date: fromBox<string | null, typeof shape.end_date>(shape.end_date),
      "rules.points.kind": z.union([unentschiedenShape.shape.kind, elfmeterschiessenShape.shape.kind]),
      "rules.points.win_points": numberBox(unentschiedenShape.shape.win_points),
      "rules.points.draw_points": numberBox(unentschiedenShape.shape.draw_points),
      "rules.points.elfmeterschiessen_win_points": numberBox(elfmeterschiessenShape.shape.elfmeterschiessen_win_points),
      "rules.points.elfmeterschiessen_loss_points": numberBox(elfmeterschiessenShape.shape.elfmeterschiessen_loss_points),
      "rules.points.loss_points": numberBox(unentschiedenShape.shape.loss_points),
      "rules.tiebreak_order": fromBox<string, typeof rules.tiebreak_order>(rules.tiebreak_order),
      "rules.number_of_gruppen": numberBox(rules.number_of_gruppen),
      "rules.teams_per_gruppe": numberBox(rules.teams_per_gruppe),
      "rules.qualifiers_per_gruppe": numberBox(rules.qualifiers_per_gruppe),
      "rules.max_kader_size": numberBox(rules.max_kader_size),
      "rules.allowed_stufen": fromBox<readonly string[], typeof rules.allowed_stufen>(rules.allowed_stufen),
      "rules.forfeit_ergebnis.sieger_tore": numberBox(rules.forfeit_ergebnis.shape.sieger_tore),
      "rules.forfeit_ergebnis.verlierer_tore": numberBox(rules.forfeit_ergebnis.shape.verlierer_tore),
      "bewerbung.start": day(bewerbungShape.shape.start),
      "bewerbung.end": day(bewerbungShape.shape.end),
      bewerbungPaused: z.boolean(),
      "registrierung.end": day(registrierungShape.shape.end),
      registrierungPaused: z.boolean(),
    })
    .partial(),
});

type Changes = z.output<typeof SaveSaison>["changes"];

/** A cleared day is a change to none, so only `undefined` keeps the stored value. */
const either = <T>(changed: T | undefined, stored: T): T => (changed === undefined ? stored : changed);

/** A worth one kind of season alone holds, as the stored season holds it: `null` where its kind holds none. */
function storedWorth(points: FLSaisonPoints, field: "draw_points" | "elfmeterschiessen_win_points" | "elfmeterschiessen_loss_points") {
  const worths: Partial<Record<typeof field, number>> = points;
  return worths[field] ?? null;
}

/** The kind the switch shows with its own worths, `null` where one of them is empty. */
function pointsOf(
  kind: FLSaisonPoints["kind"],
  {
    win,
    draw,
    elfmeterschiessenWin,
    elfmeterschiessenLoss,
    loss,
  }: Record<"win" | "loss", number> & Record<"draw" | "elfmeterschiessenWin" | "elfmeterschiessenLoss", number | null>,
): FLSaisonPoints | null {
  if (kind === "unentschieden") return draw === null ? null : { kind, win_points: win, draw_points: draw, loss_points: loss };
  return elfmeterschiessenWin === null || elfmeterschiessenLoss === null
    ? null
    : {
        kind,
        win_points: win,
        elfmeterschiessen_win_points: elfmeterschiessenWin,
        elfmeterschiessen_loss_points: elfmeterschiessenLoss,
        loss_points: loss,
      };
}

/**
 * The write replaces the whole season, so every field the editor left alone is sent as it is stored; the points go as
 * the kind the switch shows, whatever a hidden box holds.
 */
function payloadOf(saison: FLSaisonAdmin, changes: Changes): Omit<FLPatchSaisonPayload, "version"> | LaneAnswer<never> {
  const stored = saison.rules;
  const bewerbungStart = either(changes["bewerbung.start"], saison.bewerbung?.start ?? null);
  const bewerbungEnd = either(changes["bewerbung.end"], saison.bewerbung?.end ?? null);
  const kind = either(changes["rules.points.kind"], stored.points.kind);
  const draw = either(changes["rules.points.draw_points"], storedWorth(stored.points, "draw_points"));
  const elfmeterschiessenWin = either(
    changes["rules.points.elfmeterschiessen_win_points"],
    storedWorth(stored.points, "elfmeterschiessen_win_points"),
  );
  const elfmeterschiessenLoss = either(
    changes["rules.points.elfmeterschiessen_loss_points"],
    storedWorth(stored.points, "elfmeterschiessen_loss_points"),
  );
  const required = requiredOf({
    "bewerbung.start": bewerbungStart,
    "bewerbung.end": bewerbungEnd,
    "rules.points.kind": kind,
    "rules.points.draw_points": draw,
    "rules.points.elfmeterschiessen_win_points": elfmeterschiessenWin,
    "rules.points.elfmeterschiessen_loss_points": elfmeterschiessenLoss,
  });
  const points = pointsOf(kind, {
    win: either(changes["rules.points.win_points"], stored.points.win_points),
    draw,
    elfmeterschiessenWin,
    elfmeterschiessenLoss,
    loss: either(changes["rules.points.loss_points"], stored.points.loss_points),
  });
  // `requiredOf` names each empty box `pointsOf` finds, and the window's.
  if (required.length > 0 || points === null) return { ok: false, faults: required.map((box) => fault(`changes.${box}`, "required")) };
  // `open` is the form's own flag and the link's, which each box sets as its pause.
  const bewerbungPaused = either(changes.bewerbungPaused, saison.bewerbung?.open === false);
  const registrierungEnd = either(changes["registrierung.end"], saison.registrierung?.end ?? null);
  const registrierungPaused = either(changes.registrierungPaused, saison.registrierung?.open === false);

  return {
    start_date: either(changes.start_date, saison.start_date),
    end_date: either(changes.end_date, saison.end_date),
    rules: {
      points,
      tiebreak_order: either(changes["rules.tiebreak_order"], stored.tiebreak_order),
      number_of_gruppen: either(changes["rules.number_of_gruppen"], stored.number_of_gruppen),
      teams_per_gruppe: either(changes["rules.teams_per_gruppe"], stored.teams_per_gruppe),
      qualifiers_per_gruppe: either(changes["rules.qualifiers_per_gruppe"], stored.qualifiers_per_gruppe),
      max_kader_size: either(changes["rules.max_kader_size"], stored.max_kader_size),
      allowed_stufen: either(changes["rules.allowed_stufen"], stored.allowed_stufen),
      forfeit_ergebnis: {
        sieger_tore: either(changes["rules.forfeit_ergebnis.sieger_tore"], stored.forfeit_ergebnis.sieger_tore),
        verlierer_tore: either(changes["rules.forfeit_ergebnis.verlierer_tore"], stored.forfeit_ergebnis.verlierer_tore),
      },
    },
    bewerbung: bewerbungStart === null || bewerbungEnd === null ? null : { open: !bewerbungPaused, start: bewerbungStart, end: bewerbungEnd },
    registrierung: registrierungEnd === null ? null : { end: registrierungEnd, open: !registrierungPaused },
  };
}

/**
 * The version sent is the one the editor was read at, so where the season has changed since, a draw or a swap included,
 * the write refuses the save as stale rather than writing over it.
 */
export const saveSaison = action({
  lane: "admin",
  name: "saveSaison",
  input: SaveSaison,
  run: async ({ id, version, changes }): Promise<LaneAnswer<number>> => {
    // Read for the fields the editor did not change, which the wholesale write sends as stored.
    const read = await getAdminSaison(id);
    if (read === null) return { ok: false, reason: COPY.shared.failure.stale };

    const payload = payloadOf(read.saison, changes);
    if ("ok" in payload) return payload;

    const { version: stored } = await saisonsPatchSaison(id, { ...payload, version });
    return { ok: true, value: stored };
  },
});
