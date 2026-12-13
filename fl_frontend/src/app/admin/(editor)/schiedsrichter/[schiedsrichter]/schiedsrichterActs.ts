"use server";

import { z } from "zod";

import { action } from "@/core/action";
import { COPY } from "@/core/copy/shared";
import {
  schiedsrichterDeleteSchiedsrichter,
  schiedsrichterReactivateSchiedsrichter,
  schiedsrichterResendConfirmation,
} from "@/core/generated/client/sdk";
import {
  SchiedsrichterDeleteSchiedsrichterParams,
  SchiedsrichterReactivateSchiedsrichterParams,
  SchiedsrichterResendConfirmationParams,
} from "@/core/generated/zod/inputs";

/** A referee still booked for a match to come is refused, the sentence naming the matches to rebook first. */
export const retireSchiedsrichter = action({
  lane: "admin",
  name: "retireSchiedsrichter",
  input: z.object({ id: SchiedsrichterDeleteSchiedsrichterParams.shape.schiedsrichter_id }),
  run: async ({ id }) => {
    await schiedsrichterDeleteSchiedsrichter(id);
    return { ok: true, value: undefined };
  },
});

/** A referee who has not answered is mailed a fresh link, which the note names. */
export const reactivateSchiedsrichter = action({
  lane: "admin",
  name: "reactivateSchiedsrichter",
  input: z.object({ id: SchiedsrichterReactivateSchiedsrichterParams.shape.schiedsrichter_id }),
  run: async ({ id }) => {
    const { confirmation } = await schiedsrichterReactivateSchiedsrichter(id);
    return confirmation === null
      ? { ok: true, value: undefined }
      : { ok: true, value: undefined, note: COPY.shared.toast.sentTo(confirmation.email) };
  },
});

/**
 * Names no address, which the editor already shows; a retirement, an answer or an address gone since the page was read
 * is a stale page, since the editor offers the act only while the entry waits on an answer.
 */
export const sendSchiedsrichterLink = action({
  lane: "admin",
  name: "sendSchiedsrichterLink",
  input: z.object({ id: SchiedsrichterResendConfirmationParams.shape.schiedsrichter_id }),
  run: async ({ id }) => {
    await schiedsrichterResendConfirmation(id);
    return { ok: true, value: undefined };
  },
});
