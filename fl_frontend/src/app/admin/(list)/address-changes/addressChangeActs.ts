"use server";

import { z } from "zod";

import { action, fault, PAGE_HOLDER } from "@/core/action";
import { accountStandsAt } from "@/core/auth/accounts";
import { asSignInIdentifier } from "@/core/emailAddress";
import { addressChangePostAddressChangeAdmin, addressChangeResendConfirmation } from "@/core/generated/client/sdk";
import { AddressChangeResendConfirmationParams } from "@/core/generated/zod/inputs";
import { SERVER_COPY } from "@/core/serverCopy";
import { accountAtNewAddress } from "@/features/address-change/account";
import { AddressSchema, SignInAddressSchema } from "@/features/auth/schemas";

/**
 * An account standing at the new address is refused on its box here, before the dry run and the touch, since the
 * backend cannot see the sign-in store; one at the unchanged address is the person's own, which the backend refuses.
 */
export const startLostMailboxChange = action({
  lane: "admin",
  passkey: true,
  dryRun: true,
  name: "startLostMailboxChange",
  input: z.object({
    address: AddressSchema,
    email: SignInAddressSchema,
    ...PAGE_HOLDER,
  }),
  boxes: ["address", "email"],
  run: async ({ address, email }, { dryRun }) => {
    const isUnchanged = asSignInIdentifier(email) === asSignInIdentifier(address);
    if (!isUnchanged && (await accountStandsAt(email))) return { ok: false, faults: [fault("email", "address_change_taken")] };
    await addressChangePostAddressChangeAdmin({ address, email }, { dry_run: dryRun });
    return { ok: true, value: undefined };
  },
});

/**
 * Refused before the re-mint, which kills the earlier link, where an account has come to stand at the new address,
 * since a fresh link would be refused at its press.
 */
export const resendChangeLink = action({
  lane: "admin",
  passkey: true,
  name: "resendChangeLink",
  input: AddressChangeResendConfirmationParams.extend(PAGE_HOLDER),
  run: async ({ address_change_id }) => {
    if (await accountAtNewAddress({ address_change_id })) {
      return { ok: false, errorCode: "address_change_taken", reason: SERVER_COPY.refusalLine.address_change_taken };
    }
    await addressChangeResendConfirmation(address_change_id);
    return { ok: true, value: undefined };
  },
});
