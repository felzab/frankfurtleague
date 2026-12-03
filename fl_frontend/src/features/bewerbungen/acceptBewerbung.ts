"use server";

import { z } from "zod";

import { action, blankIsNull, numberBox } from "@/core/action";
import { COPY } from "@/core/copy/shared";
import { bewerbungenAcceptBewerbung } from "@/core/generated/client/sdk";
import { BewerbungenAcceptBewerbungBody, BewerbungenAcceptBewerbungParams } from "@/core/generated/zod/inputs";

const accepted = BewerbungenAcceptBewerbungBody.shape;

/**
 * Accepts the application on the version its page read, entering the club into the season, creating it for a new
 * school, and owing every person the acceptance, in one write.
 */
export const acceptBewerbung = action({
  lane: "admin",
  name: "acceptBewerbung",
  input: z.object({
    id: BewerbungenAcceptBewerbungParams.shape.bewerbung_id,
    gruppe: accepted.gruppe,
    trikot_farbe: blankIsNull(accepted.trikot_farbe),
    // A known club's closed box posts nothing, no code to set; an open one, a new school's, is judged as a code, so its
    // derived rule requires it.
    shorthand: accepted.shorthand.options[0].optional().transform((code) => code ?? null),
    version: numberBox(accepted.version),
  }),
  boxes: ["shorthand", "trikot_farbe"],
  examples: { shorthand: COPY.team.shorthandExample },
  run: async ({ id, ...body }) => {
    await bewerbungenAcceptBewerbung(id, body);
    return { ok: true, value: undefined };
  },
});
