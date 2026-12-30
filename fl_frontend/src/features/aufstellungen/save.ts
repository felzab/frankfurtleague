import "server-only";

import { z } from "zod";

import { COPY } from "@/core/copy/shared";
import { AufstellungenPutAufstellungBody, AufstellungenPutAufstellungParams } from "@/core/generated/zod/inputs";
import { FREE } from "@/kit/freeSpot";

import { STARTERS_MAX } from "./constants";
import { payloadOf, refusedPupils } from "./payload";

import type { LaneAnswer } from "@/core/action";
import type { Copy } from "@/core/copy";
import type { FLAufstellungPayload, FLAufstellungResponse, FLVersionResponse } from "@/core/generated/client/types";

const { shape } = AufstellungenPutAufstellungBody;

// The editor names pupils alone, and the stored entries naming nobody go back as stored.
const ids = shape.spieler.element.shape.spieler_id.options[0];

/** A line-up as its editor posts it, the team's and the league's alike. */
export const SaveAufstellung = z.object({
  team_id: AufstellungenPutAufstellungParams.shape.team_id,
  id: AufstellungenPutAufstellungParams.shape.spiel_id,
  version: shape.version,
  // The eleven spots by their slot, a free one empty, and the bench.
  changes: z
    .object({
      formation: shape.formation,
      spots: z
        .array(ids.or(z.literal(FREE)))
        .length(STARTERS_MAX)
        .readonly(),
      bench: z.array(ids).readonly(),
    })
    .partial(),
});

/**
 * The write takes the line-up whole, so what the editor left alone is sent as `stored`, read again by the lane, and a
 * line-up saved since the editor's version is refused as stale rather than written over.
 */
export async function savedOver(
  stored: FLAufstellungResponse | null,
  { version, changes }: z.output<typeof SaveAufstellung>,
  put: (payload: FLAufstellungPayload) => Promise<FLVersionResponse>,
  noteOf: (payload: FLAufstellungPayload) => { note?: Copy } = () => ({}),
): Promise<LaneAnswer<number>> {
  if (stored === null) return { ok: false, reason: COPY.shared.failure.stale };
  const payload = payloadOf(stored, changes, version);
  try {
    const { version: value } = await put(payload);
    return { ok: true, value, ...noteOf(payload) };
  } catch (error) {
    // A pupil refused by entry is marked on their mark; every other refusal the action words.
    const pupils = refusedPupils(error, payload.spieler);
    if (pupils === undefined) throw error;
    return pupils;
  }
}
