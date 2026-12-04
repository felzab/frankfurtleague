"use server";

import { z } from "zod";

import { action, PAGE_HOLDER } from "@/core/action";
import { accountStandsAt } from "@/core/auth/accounts";
import { endSessionsOfAddress } from "@/core/auth/accountSessions";
import { asRefusal } from "@/core/errors";
import { banListDeleteBanListEntry, banListPostBanListEntry } from "@/core/generated/client/sdk";
import { BanListDeleteBanListEntryParams, BanListPostBanListEntryBody } from "@/core/generated/zod/inputs";
import { SignInPayloadSchema } from "@/features/auth/schemas";

/** Judged by the fault's own kind, since a refusal naming several faults carries its first one's code, whichever it is. */
const refusedAsListed = (failed: unknown): boolean => asRefusal(failed)?.refusedFields.some(({ kind }) => kind === "address_barred") ?? false;

/** The address is held to the sign-in's own rule, since the published one takes an empty box. */
const BanForm = z.object({
  email: SignInPayloadSchema.shape.email,
  ban_reason: BanListPostBanListEntryBody.shape.ban_reason,
  ...PAGE_HOLDER,
});

const LiftInput = z.object({ id: BanListDeleteBanListEntryParams.shape.ban_list_entry_id, ...PAGE_HOLDER });

/**
 * The ban is written before any sign-out, so a sign-in completing after the write is refused as its session is made,
 * and every session begun before it is ended by the same press.
 */
export const enterBan = action({
  lane: "admin",
  passkey: true,
  dryRun: true,
  name: "enterBan",
  input: BanForm,
  boxes: ["email", "ban_reason"],
  run: async ({ email, ban_reason }, { dryRun }) => {
    // Read ahead of the write, so the ban owes its own notice in its own transaction; a store that cannot say throws
    // here, and nothing is written. The dry run judges no notice, so it asks no store.
    const account = !dryRun && (await accountStandsAt(email));

    try {
      await banListPostBanListEntry({ email, ban_reason, notify: account }, { dry_run: dryRun });
    } catch (failed) {
      // A first press whose answer was lost or whose sign-out failed left the ban standing and its sessions running, and
      // only this press, its dry run included, can still end them before the refusal goes on.
      if (refusedAsListed(failed)) await endSessionsOfAddress(email);
      throw failed;
    }
    if (dryRun) return { ok: true, value: undefined };

    // After the write is acknowledged, so nobody is signed out by a request that then failed.
    await endSessionsOfAddress(email);
    return { ok: true, value: undefined };
  },
});

/** A row another administrator lifted first answers 404, which the builder words as a stale page. */
export const liftBan = action({
  lane: "admin",
  passkey: true,
  name: "liftBan",
  input: LiftInput,
  run: async ({ id }) => {
    await banListDeleteBanListEntry(id);
    return { ok: true, value: undefined };
  },
});
