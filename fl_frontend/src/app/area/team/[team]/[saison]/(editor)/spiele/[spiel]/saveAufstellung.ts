"use server";

import { z } from "zod";

import { action } from "@/core/action";
import { COPY } from "@/core/copy/shared";
import { aufstellungenPutAufstellungSelf } from "@/core/generated/client/sdk";
import { AufstellungenPutAufstellungSelfBody, AufstellungenPutAufstellungSelfParams } from "@/core/generated/zod/inputs";
import { SERVER_COPY } from "@/core/serverCopy";
import { STARTERS_MAX } from "@/features/aufstellungen/constants";
import { payloadOf, refusedPupils } from "@/features/aufstellungen/payload";
import { getAufstellungSelf } from "@/features/aufstellungen/queries";
import { FREE } from "@/kit/freeSpot";

import type { LaneAnswer } from "@/core/action";
import type { Copy } from "@/core/copy";
import type { FLAufstellungEntry } from "@/core/generated/client/types";

// A pupil's id: the editor names pupils alone, and the stored entries naming nobody go back as stored.
const ids = AufstellungenPutAufstellungSelfBody.shape.spieler.element.shape.spieler_id.options[0];

const SaveAufstellung = z.object({
  team_id: AufstellungenPutAufstellungSelfParams.shape.team_id,
  id: AufstellungenPutAufstellungSelfParams.shape.spiel_id,
  version: AufstellungenPutAufstellungSelfBody.shape.version,
  // The eleven spots by their slot, a free one empty, and the bench.
  changes: z
    .object({
      formation: AufstellungenPutAufstellungSelfBody.shape.formation,
      startelf: z
        .array(ids.or(z.literal(FREE)))
        .length(STARTERS_MAX)
        .readonly(),
      bank: z.array(ids).readonly(),
    })
    .partial(),
});

/** The write takes the line-up whole, so the half the editor left alone is read again here and sent as stored. */
export const saveAufstellung = action({
  lane: "person",
  // The backend judges the seat on the club in the fixture's season inside the write.
  claim: "record",
  name: "saveAufstellung",
  input: SaveAufstellung,
  run: async ({ team_id, id, version, changes }): Promise<LaneAnswer<number>> => {
    const stored = await getAufstellungSelf(id, team_id);
    if (stored === null) return { ok: false, reason: COPY.shared.failure.stale };

    const payload = payloadOf(stored, changes, version);
    let written;
    try {
      written = await aufstellungenPutAufstellungSelf(id, team_id, payload);
    } catch (error) {
      // A pupil refused by entry is marked on their mark; every other refusal the action words.
      const pupils = refusedPupils(error, payload.spieler);
      if (pupils === undefined) throw error;
      return pupils;
    }
    const short = shortfallsOf(payload.spieler);
    return short === null
      ? { ok: true, value: written.version }
      : { ok: true, value: written.version, note: SERVER_COPY.aufstellung.savedShort(short) };
  },
});

/** A short line-up is saved all the same, so the save's note is where the contact learns it before the match day. */
function shortfallsOf(spieler: readonly FLAufstellungEntry[]): [Copy, ...Copy[]] | null {
  const words = SERVER_COPY.aufstellung.shortfall;
  const [first, ...rest] = [
    ...(spieler.length < STARTERS_MAX ? [words.picked(spieler.length)] : []),
    ...(spieler.some((entry) => entry.starts) ? [] : [words.startelf]),
  ];
  return first === undefined ? null : [first, ...rest];
}
