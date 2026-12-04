"use server";

import { headers } from "next/headers";

import { z } from "zod";

import { action, PAGE_HOLDER } from "@/core/action";
import { requestAccountDeletion } from "@/core/auth/accounts";
import { accountDeleteAddressChange, accountPostAddressChange } from "@/core/generated/client/sdk";
import { SignInAddressSchema } from "@/features/auth/schemas";

/**
 * The touch is the one check guarding it, since the backend judges no fresh sign-in, and the start answers alike
 * whatever the new address holds, so it tells nobody which addresses hold an account.
 */
export const startAddressChange = action({
  lane: "person",
  claim: "account",
  passkey: true,
  dryRun: true,
  name: "startAddressChange",
  input: z.object({ email: SignInAddressSchema, ...PAGE_HOLDER }),
  boxes: ["email"],
  run: async ({ email }, { dryRun }) => {
    await accountPostAddressChange({ email }, { dry_run: dryRun });
    return { ok: true, value: undefined };
  },
});

/** The withdrawal hands nothing over, so it asks no touch. */
export const withdrawAddressChange = action({
  lane: "person",
  claim: "account",
  name: "withdrawAddressChange",
  input: z.object(PAGE_HOLDER),
  run: async () => {
    await accountDeleteAddressChange();
    return { ok: true, value: undefined };
  },
});

/**
 * Mailed to the session's own address, never a posted one, and answered alike either way, since the library answers a
 * send that failed as one that went.
 */
export const requestErasure = action({
  lane: "person",
  claim: "account",
  name: "requestErasure",
  input: z.object(PAGE_HOLDER),
  run: async () => {
    await requestAccountDeletion(await headers());
    return { ok: true, value: undefined };
  },
});
