"use server";

import { refresh } from "next/cache";
import { headers } from "next/headers";

import { z } from "zod";

import { action, PAGE_HOLDER } from "@/core/action";
import { changeOwnAddress, provePreviousAddress, requestAccountDeletion, sendPreviousAddressCode } from "@/core/auth/accounts";
import { endOtherSessions } from "@/core/auth/accountSessions";
import { codeMailCapped } from "@/core/auth/library";
import { PUBLIC_COPY } from "@/core/copy/public";
import { COPY } from "@/core/copy/shared";
import { asSignInIdentifier } from "@/core/emailAddress";
import { accountPostAddressChange } from "@/core/generated/client/sdk";
import { SERVER_COPY } from "@/core/serverCopy";
import { SIGN_IN_CODE_LENGTH } from "@/core/signInCode";
import { SignInAddressSchema } from "@/features/auth/schemas";

import type { LaneAnswer } from "@/core/action";
import type { AddressCode } from "@/core/auth/accounts";

/**
 * Mails the present mailbox the first code, which no later step runs without, so its touch guards the whole change. What
 * the new address holds is told by no answer before that mailbox is proved.
 */
export const startAddressChange = action({
  lane: "person",
  claim: "account",
  passkey: true,
  dryRun: true,
  name: "startAddressChange",
  input: z.object({ email: SignInAddressSchema, ...PAGE_HOLDER }),
  boxes: ["email"],
  run: async ({ email }, { served, dryRun }) => {
    await accountPostAddressChange({ email }, { dry_run: true });
    if (dryRun) return { ok: true, value: undefined };
    if (await codeMailCapped(served.user.email)) return { ok: false, reason: COPY.shared.failure.tooManyAttempts };
    await sendPreviousAddressCode(served.user.email, await headers());
    return { ok: true, value: undefined };
  },
});

/** The new address travels with each code, which the library's second code is bound to. */
const TYPED_CODE = z.object({ email: SignInAddressSchema, code: z.string().length(SIGN_IN_CODE_LENGTH), ...PAGE_HOLDER });

const CODE_ANSWERS: Readonly<Record<AddressCode, LaneAnswer>> = {
  passed: { ok: true, value: undefined },
  wrong: { ok: false, reason: PUBLIC_COPY.signIn.refusal.codeWrong },
  spent: { ok: false, reason: PUBLIC_COPY.signIn.refusal.codeSpent },
  taken: { ok: false, errorCode: "address_change_taken", reason: SERVER_COPY.refusalLine.address_change_taken },
};

/** Checks the present mailbox's code and mails the new one its own. */
export const provePrevious = action({
  lane: "person",
  claim: "account",
  name: "provePrevious",
  input: TYPED_CODE,
  run: async ({ email, code }) => CODE_ANSWERS[await provePreviousAddress(code, asSignInIdentifier(email), await headers())],
});

/** Checks the new mailbox's code, moves the person there and signs out every other device, one of which may be lost. */
export const changeAddress = action({
  lane: "person",
  claim: "account",
  name: "changeAddress",
  input: TYPED_CODE,
  run: async ({ email, code }, { served }) => {
    const answer = await changeOwnAddress(code, asSignInIdentifier(email), await headers());
    if (answer === "passed") {
      await endOtherSessions(served.user.id, served.session.id);
      // The sign-in store holds what changed, past every cached read: the page is drawn for the new address.
      refresh();
    }
    return CODE_ANSWERS[answer];
  },
});

/**
 * Mailed to the session's own address, never a posted one. The library answers a send that failed as one that went, so
 * only the address's hour of mails is told as spent.
 */
export const requestErasure = action({
  lane: "person",
  claim: "account",
  name: "requestErasure",
  input: z.object(PAGE_HOLDER),
  run: async (_input, { served }) => {
    if (await codeMailCapped(served.user.email)) return { ok: false, reason: COPY.shared.failure.tooManyAttempts };
    await requestAccountDeletion(await headers());
    return { ok: true, value: undefined };
  },
});
