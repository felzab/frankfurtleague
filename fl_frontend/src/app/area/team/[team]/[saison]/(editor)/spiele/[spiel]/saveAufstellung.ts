"use server";

import { z } from "zod";

import { action } from "@/core/action";
import { COPY } from "@/core/copy/shared";
import { aufstellungenPutAufstellungSelf } from "@/core/generated/client/sdk";
import { AufstellungenPutAufstellungSelfBody, AufstellungenPutAufstellungSelfParams } from "@/core/generated/zod/inputs";
import { SERVER_COPY } from "@/core/serverCopy";
import { STARTERS_MAX } from "@/features/aufstellungen/constants";
import { entriesOf, FORMATION, refusedRows } from "@/features/aufstellungen/payload";
import { getAufstellungSelf } from "@/features/aufstellungen/queries";

import type { LaneAnswer } from "@/core/action";
import type { Copy } from "@/core/copy";
import type { FLAufstellungEntry } from "@/core/generated/client/types";

// A pupil's id: the editor names pupils alone, and the stored entries naming nobody go back as stored.
const ids = AufstellungenPutAufstellungSelfBody.shape.spieler.element.shape.spieler_id.options[0];

const SaveAufstellung = z.object({
  team_id: AufstellungenPutAufstellungSelfParams.shape.team_id,
  id: AufstellungenPutAufstellungSelfParams.shape.spiel_id,
  version: AufstellungenPutAufstellungSelfBody.shape.version,
  changes: z.object({ picked: z.array(ids).readonly(), starters: z.array(ids).readonly() }).partial(),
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

    const spieler = entriesOf(stored, changes);
    let written;
    try {
      written = await aufstellungenPutAufstellungSelf(id, team_id, { formation: FORMATION, spieler, version });
    } catch (error) {
      // A pupil refused by entry is marked on their row; every other refusal the action words.
      const rows = refusedRows(error, spieler);
      if (rows === undefined) throw error;
      return rows;
    }
    const short = shortfallsOf(spieler);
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
