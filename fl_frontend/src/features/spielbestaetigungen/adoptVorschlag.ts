"use server";

import { z } from "zod";

import { action } from "@/core/action";
import { spielbestaetigungenAdoptSpielbestaetigung, spielbestaetigungenDiscardSpielbestaetigung } from "@/core/generated/client/sdk";
import {
  SpielbestaetigungenAdoptSpielbestaetigungParams,
  SpielbestaetigungenDiscardSpielbestaetigungParams,
} from "@/core/generated/zod/inputs";
import { movedBy } from "@/features/spiele/movedBy";

import { sweepBehindTheResponse } from "./sweep";

/**
 * Moves the fixture to the slot a club's open decline proposes through the fixture's own save, whose refusals name paths
 * of a body the adoption does not post, so each reads the status line's sentence that path picks.
 */
export const adoptVorschlag = action({
  lane: "admin",
  name: "adoptVorschlag",
  input: z.object({ id: SpielbestaetigungenAdoptSpielbestaetigungParams.shape.spielbestaetigung_id }),
  run: async ({ id }) => {
    const written = await spielbestaetigungenAdoptSpielbestaetigung(id);
    // Whatever the day, since neither the row's id nor the answer names one, and a pass run twice mails nothing twice.
    sweepBehindTheResponse();
    return { ok: true, value: undefined, ...movedBy(written).note };
  },
});

/**
 * Closes a club's open decline whose proposed date the league will not take: the date stands, and the club is told
 * so.
 */
export const discardVorschlag = action({
  lane: "admin",
  name: "discardVorschlag",
  input: z.object({ id: SpielbestaetigungenDiscardSpielbestaetigungParams.shape.spielbestaetigung_id }),
  run: async ({ id }) => {
    await spielbestaetigungenDiscardSpielbestaetigung(id);
    return { ok: true, value: undefined };
  },
});
