"use server";

import { z } from "zod";

import { action } from "@/core/action";
import { COPY } from "@/core/copy/shared";
import { aufstellungenPutAufstellung } from "@/core/generated/client/sdk";
import { AufstellungenPutAufstellungBody, AufstellungenPutAufstellungParams } from "@/core/generated/zod/inputs";
import { STARTERS_MAX } from "@/features/aufstellungen/constants";
import { payloadOf, refusedPupils } from "@/features/aufstellungen/payload";
import { getAufstellung } from "@/features/aufstellungen/queries";
import { FREE } from "@/kit/freeSpot";

import type { LaneAnswer } from "@/core/action";

// The editor names pupils alone, and the stored entries naming nobody go back as stored.
const ids = AufstellungenPutAufstellungBody.shape.spieler.element.shape.spieler_id.options[0];

const SaveAufstellung = z.object({
  team_id: AufstellungenPutAufstellungParams.shape.team_id,
  id: AufstellungenPutAufstellungParams.shape.spiel_id,
  version: AufstellungenPutAufstellungBody.shape.version,
  // The eleven spots by their slot, a free one empty, and the bench.
  changes: z
    .object({
      formation: AufstellungenPutAufstellungBody.shape.formation,
      startelf: z
        .array(ids.or(z.literal(FREE)))
        .length(STARTERS_MAX)
        .readonly(),
      bank: z.array(ids).readonly(),
    })
    .partial(),
});

/**
 * The write takes the line-up whole, so the half the editor left alone is sent as stored, read again here, and a
 * line-up saved since the editor's version is refused as stale rather than written over.
 */
export const saveAufstellung = action({
  lane: "admin",
  name: "saveAdminAufstellung",
  input: SaveAufstellung,
  run: async ({ team_id, id, version, changes }): Promise<LaneAnswer<number>> => {
    const stored = await getAufstellung(id, team_id);
    if (stored === null) return { ok: false, reason: COPY.shared.failure.stale };

    const payload = payloadOf(stored, changes, version);
    let written;
    try {
      written = await aufstellungenPutAufstellung(id, team_id, payload);
    } catch (error) {
      // A pupil refused by entry is marked on their mark; every other refusal the action words.
      const pupils = refusedPupils(error, payload.spieler);
      if (pupils === undefined) throw error;
      return pupils;
    }
    return { ok: true, value: written.version };
  },
});
