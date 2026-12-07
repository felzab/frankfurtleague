"use server";

import { z } from "zod";

import { action, PAGE_HOLDER } from "@/core/action";
import { accountStandsAt } from "@/core/auth/accounts";
import { endSessionsOfAddress } from "@/core/auth/accountSessions";
import { ADMIN_COPY } from "@/core/copy/admin";
import { asRefusal } from "@/core/errors";
import { banListDeleteBanListEntry, banListPostBanListEntry } from "@/core/generated/client/sdk";
import { BanListDeleteBanListEntryParams, BanListPostBanListEntryBody } from "@/core/generated/zod/inputs";
import { AddressSchema } from "@/features/auth/schemas";

import type { LaneAnswer } from "@/core/action";
import type { FLBanListSeatTeam } from "@/core/generated/client/types";

/** Judged by the fault's own kind, since a refusal naming several faults carries its first one's code, whichever it is. */
const refusedAsListed = (failed: unknown): boolean => asRefusal(failed)?.refusedFields.some(({ kind }) => kind === "address_barred") ?? false;

/** The address is held to the rule every address box shares, since the published one takes an empty box. */
const BanForm = z.object({
  email: AddressSchema,
  ban_reason: BanListPostBanListEntryBody.shape.ban_reason,
  /** The clubs the person was warned of, by their ids: the token of the question the dry run held the ban back for. */
  confirm: z.string().optional(),
  ...PAGE_HOLDER,
});

const LiftInput = z.object({ id: BanListDeleteBanListEntryParams.shape.ban_list_entry_id, ...PAGE_HOLDER });

/** A passing dry run's answer: the ban is held back until the person confirms the very clubs whose requests it ends. */
function warnedOf(teams: readonly FLBanListSeatTeam[], confirmed: string | undefined): LaneAnswer {
  const confirm = teams.map(({ team_id }) => team_id).join(" ");
  if (teams.length === 0 || confirmed === confirm) return { ok: true, value: undefined };
  return { ok: false, ask: { subject: ADMIN_COPY.banList.seatOf(teams.map(({ name }) => ({ record: name }))), confirm } };
}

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
  run: async ({ email, ban_reason, confirm }, { dryRun }) => {
    // Read before the write, so the ban owes its notice in its own transaction and a store that cannot answer throws
    // with nothing written.
    const account = !dryRun && (await accountStandsAt(email));

    try {
      const { teams } = await banListPostBanListEntry({ email, ban_reason, notify: account }, { dry_run: dryRun });
      if (dryRun) return warnedOf(teams, confirm);
    } catch (failed) {
      // A first press whose answer was lost or whose sign-out failed left the ban standing and its sessions running, and
      // only this press, its dry run included, can still end them before the refusal goes on.
      if (refusedAsListed(failed)) await endSessionsOfAddress(email);
      throw failed;
    }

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
