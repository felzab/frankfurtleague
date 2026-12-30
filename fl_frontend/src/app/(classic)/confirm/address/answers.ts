"use server";

import { redirect } from "next/navigation";

import { z } from "zod";

import { action } from "@/core/action";
import { addressChangePostAddressChangeAnswer, addressChangePostAddressChangeStop } from "@/core/generated/client/sdk";
import { AddressChangePostAddressChangeAnswerBody } from "@/core/generated/zod/inputs";
import { forgetMailedLink } from "@/core/mailedLink";
import { ROUTES } from "@/core/routes";
import { accountAtNewAddress } from "@/features/address-change/account";
import { endsTheLink } from "@/features/address-change/refusals";

import { confirmedAt, DECLINED_AT, LINK_INVALID, STOPPED_AT } from "./ends";

import type { EndState } from "@/kit/MailedPage";

const { token } = AddressChangePostAddressChangeAnswerBody.shape;

export const answerAddressChange = action({
  lane: "public",
  name: "answerAddressChange",
  input: z.object({ token, act: z.enum(["primary", "secondary"]) }),
  exempt: "mailedLink",
  run: async ({ token: link, act }): Promise<{ ok: true; value: EndState }> => {
    const answer = act === "primary" ? "confirmed" : "declined";
    // The sign-in store is this server's, so an account at the new address is refused here.
    if (answer === "confirmed" && (await accountAtNewAddress({ token: link }))) return { ok: true, value: LINK_INVALID };

    let answered;
    try {
      answered = await addressChangePostAddressChangeAnswer({ token: link, answer });
    } catch (error) {
      if (!endsTheLink(error)) throw error;
      // Answered, ended or refused since the page opened, the link ends as no longer valid, one message for every cause.
      return { ok: true, value: LINK_INVALID };
    }

    await forgetMailedLink(ROUTES.addressChangeConfirmation.path());
    redirect(answered.effective_from === null ? DECLINED_AT : confirmedAt(answered.effective_from));
  },
});

export const stopAddressChange = action({
  lane: "public",
  name: "stopAddressChange",
  input: z.object({ token }),
  exempt: "mailedLink",
  run: async ({ token: link }): Promise<{ ok: true; value: EndState }> => {
    try {
      await addressChangePostAddressChangeStop({ token: link });
    } catch (error) {
      if (!endsTheLink(error)) throw error;
      return { ok: true, value: LINK_INVALID };
    }
    await forgetMailedLink(ROUTES.addressChangeConfirmation.path());
    redirect(STOPPED_AT);
  },
});
