"use server";

import { z } from "zod";

import { action } from "@/core/action";
import { spielbestaetigungenPostSchiedsrichterAnswer } from "@/core/generated/client/sdk";
import {
  SpielbestaetigungenPostSchiedsrichterAnswerBody,
  SpielbestaetigungenPostSchiedsrichterAnswerParams,
} from "@/core/generated/zod/inputs";

const ID = SpielbestaetigungenPostSchiedsrichterAnswerParams.shape.spielbestaetigung_id;

/** The first answer binds, and a row answered, closed or moved since the page was read is refused as a stale page. */
export const agreeEinteilung = action({
  lane: "person",
  claim: "record",
  name: "agreeEinteilung",
  input: z.object({ id: ID }),
  run: async ({ id }) => {
    await spielbestaetigungenPostSchiedsrichterAnswer(id, { answer: "agreed", reason: null });
    return { ok: true, value: undefined };
  },
});

/**
 * The reason's text branch alone, which the body types nullable for an agreement, so the box is required in the browser
 * as the backend requires it of a decline.
 */
export const declineEinteilung = action({
  lane: "person",
  claim: "record",
  name: "declineEinteilung",
  input: z.object({ id: ID, reason: SpielbestaetigungenPostSchiedsrichterAnswerBody.shape.reason.options[0] }),
  run: async ({ id, reason }) => {
    await spielbestaetigungenPostSchiedsrichterAnswer(id, { answer: "declined", reason });
    return { ok: true, value: undefined };
  },
});
