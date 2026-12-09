"use server";

import { redirect } from "next/navigation";

import { z } from "zod";

import { action } from "@/core/action";
import { endSessionsOfAddress } from "@/core/auth/accountSessions";
import { requestOf } from "@/core/errors";
import { addressChangePostAddressChangeAnswer, addressChangePostAddressChangeStop } from "@/core/generated/client/sdk";
import { AddressChangePostAddressChangeAnswerBody } from "@/core/generated/zod/inputs";
import { logger } from "@/core/logging";
import { forgetMailedLink } from "@/core/mailedLink";
import { ROUTES } from "@/core/routes";
import { accountAtNewAddress } from "@/features/address-change/account";
import { runAddressChangeMoves } from "@/features/address-change/moves";
import { endsTheLink } from "@/features/address-change/refusals";

import { doneAt, LINK_INVALID, STOPPED_AT } from "./ends";

import type { EndState } from "@/kit/MailedPage";

const { token } = AddressChangePostAddressChangeAnswerBody.shape;

export const answerAddressChange = action({
  lane: "public",
  name: "answerAddressChange",
  input: z.object({
    token,
    // `side` and `way` word the end alone; the backend tells the links apart by the token.
    side: z.enum(["previous", "new"]),
    way: z.enum(["account", "waiting_period"]),
    act: z.enum(["primary", "secondary"]),
  }),
  exempt: "mailedLink",
  run: async ({ token: link, side, way, act }): Promise<{ ok: true; value: EndState }> => {
    const answer = act === "primary" ? "confirmed" : "declined";
    // The sign-in store is this server's, so an account at the new address is refused here, whatever side the form
    // posts, which a holder can edit: the lookup answers only the new mailbox's token.
    if (answer === "confirmed" && (await accountAtNewAddress({ token: link }))) return { ok: true, value: LINK_INVALID };

    let answered;
    try {
      answered = await addressChangePostAddressChangeAnswer({ token: link, answer });
    } catch (error) {
      if (!endsTheLink(error)) throw error;
      // Answered, ended or refused since the page opened, the link ends as no longer valid, one message for every cause.
      return { ok: true, value: LINK_INVALID };
    }

    if (answered.effective) await carryTheAccount();
    // The change may have been started from a session the address's holder no longer holds, such as an old phone's.
    if (answered.address !== null) await endSessionsOfAddress(answered.address);
    await forgetMailedLink(ROUTES.addressChangeConfirmation.path());
    redirect(doneAt(side, answered.answer, answered.effective_from, way));
  },
});

export const stopAddressChange = action({
  lane: "public",
  name: "stopAddressChange",
  input: z.object({ token }),
  exempt: "mailedLink",
  run: async ({ token: link }): Promise<{ ok: true; value: EndState }> => {
    let stopped;
    try {
      stopped = await addressChangePostAddressChangeStop({ token: link });
    } catch (error) {
      if (!endsTheLink(error)) throw error;
      return { ok: true, value: LINK_INVALID };
    }
    // As on a decline: the stop is the holder's word that the change was not theirs.
    if (stopped.address !== null) await endSessionsOfAddress(stopped.address);
    await forgetMailedLink(ROUTES.addressChangeConfirmation.path());
    redirect(STOPPED_AT);
  },
});

/**
 * Awaited rather than run in Next's `after`: the done end invites a sign-in at the new address, which opens a fresh account
 * while the carry is owed and leaves an administrator's passkeys on the old one; a failure is left to the hourly pass.
 */
async function carryTheAccount(): Promise<void> {
  try {
    await runAddressChangeMoves();
  } catch (failed) {
    // The name alone: a failure in the sign-in store routinely carries the address.
    logger.error("address_change.carry_failed", undefined, { name: failed instanceof Error ? failed.name : "unknown", ...requestOf(failed) });
  }
}
