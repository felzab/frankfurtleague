"use server";

import { z } from "zod";

import { action } from "@/core/action";
import { COPY } from "@/core/copy/shared";
import { aufstellungenPutAufstellung } from "@/core/generated/client/sdk";
import { AufstellungenPutAufstellungBody, AufstellungenPutAufstellungParams } from "@/core/generated/zod/inputs";
import { entriesOf, FORMATION, refusedRows } from "@/features/aufstellungen/payload";
import { getAufstellung } from "@/features/aufstellungen/queries";

import type { LaneAnswer } from "@/core/action";

// The editor names pupils alone, and the stored entries naming nobody go back as stored.
const ids = AufstellungenPutAufstellungBody.shape.spieler.element.shape.spieler_id.options[0];

const SaveAufstellung = z.object({
  team_id: AufstellungenPutAufstellungParams.shape.team_id,
  id: AufstellungenPutAufstellungParams.shape.spiel_id,
  version: AufstellungenPutAufstellungBody.shape.version,
  changes: z.object({ picked: z.array(ids).readonly(), starters: z.array(ids).readonly() }).partial(),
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

    const spieler = entriesOf(stored, changes);
    let written;
    try {
      written = await aufstellungenPutAufstellung(id, team_id, { formation: FORMATION, spieler, version });
    } catch (error) {
      // A pupil refused by entry is marked on their row; every other refusal the action words.
      const rows = refusedRows(error, spieler);
      if (rows === undefined) throw error;
      return rows;
    }
    return { ok: true, value: written.version };
  },
});
