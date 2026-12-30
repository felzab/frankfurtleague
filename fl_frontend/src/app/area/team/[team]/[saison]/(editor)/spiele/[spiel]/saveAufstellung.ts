"use server";

import { action } from "@/core/action";
import { aufstellungenPutAufstellungSelf } from "@/core/generated/client/sdk";
import { SERVER_COPY } from "@/core/serverCopy";
import { STARTERS_MAX } from "@/features/aufstellungen/constants";
import { getAufstellungSelf } from "@/features/aufstellungen/queries";
import { SaveAufstellung, savedOver } from "@/features/aufstellungen/save";

import type { Copy } from "@/core/copy";
import type { FLAufstellungEntry } from "@/core/generated/client/types";

export const saveAufstellung = action({
  lane: "person",
  // The backend judges the seat on the club in the fixture's season inside the write.
  claim: "record",
  name: "saveAufstellung",
  input: SaveAufstellung,
  run: async (save) =>
    savedOver(
      await getAufstellungSelf(save.id, save.team_id),
      save,
      (payload) => aufstellungenPutAufstellungSelf(save.id, save.team_id, payload),
      ({ spieler }) => {
        const short = shortfallsOf(spieler);
        return short === null ? {} : { note: SERVER_COPY.aufstellung.savedShort(short) };
      },
    ),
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
