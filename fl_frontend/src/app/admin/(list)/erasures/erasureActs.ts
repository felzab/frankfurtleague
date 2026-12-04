"use server";

import { z } from "zod";

import { action, PAGE_HOLDER } from "@/core/action";
import { accountHoldingsAt, deleteAccountFor } from "@/core/auth/accounts";
import { ADMIN_COPY } from "@/core/copy/admin";
import { COPY } from "@/core/copy/shared";
import { formatNumber } from "@/core/format";
import { identityGetErasureView, identityPostErasure } from "@/core/generated/client/sdk";
import { IdentityPostErasureBody } from "@/core/generated/zod/inputs";
import { logger } from "@/core/logging";
import { SERVER_COPY } from "@/core/serverCopy";

import type { Copy } from "@/core/copy";
import type { FLErasureViewResponse } from "@/core/generated/client/types";
import type { Fact } from "@/kit/Facts";

const WORDS = ADMIN_COPY.erasure;

/** What the confirmation counts: the league's records, then the account's, which the sign-in store holds. */
type ErasureCounts = FLErasureViewResponse & { account: number; passkeys: number };

/** The rows the confirmation can show, in the order it shows them. */
const COUNTS = [
  [COPY.template.account, "account"],
  [COPY.shared.passkeys, "passkeys"],
  [COPY.shared.spieler, "spieler"],
  [COPY.shared.schiedsrichter, "schiedsrichter"],
  [WORDS.count.teamSeats, "kontakt_seats"],
  [WORDS.count.bewerbungSeats, "bewerbung_seats"],
  [COPY.page.registrierungen, "registrierungen"],
  [WORDS.count.spiele, "spiele"],
  [COPY.shared.erasureCount.addressChanges, "address_change"],
  [COPY.shared.erasureCount.grant, "grants"],
] as const satisfies ReadonlyArray<readonly [Copy, keyof ErasureCounts]>;

const factsOf = (counts: ErasureCounts): Fact[] =>
  COUNTS.filter(([, key]) => counts[key] > 0).map(([label, key]) => ({
    label,
    value: { record: formatNumber(counts[key]) },
    figures: true,
  }));

/**
 * Takes the erasure's own input, so a box the erasure would refuse is refused before the question; an address holding
 * nothing keeps the act, since the log's address step still runs.
 */
export const readErasureCounts = action({
  lane: "admin",
  name: "readErasureCounts",
  input: IdentityPostErasureBody,
  boxes: ["email"],
  run: async ({ email, reason }) => {
    const view = await identityGetErasureView({ email });
    // After the view, whose refusal leaves the sign-in store unread.
    const counts = factsOf({ ...view, ...(await accountHoldingsAt(email)) });
    const consequence = counts.length === 0 ? COPY.shared.nothingAtAddress : WORDS.consequence;
    // An erased grant is told to every administrator who remains, as a removal's is, and so is a change of a holder's
    // address the erasure ends.
    const tells = view.grants > 0 || view.tells_the_holders;
    const facts = tells ? [...counts, { label: ADMIN_COPY.facts.mailTo, value: ADMIN_COPY.mailTo.holders }] : counts;
    return { ok: true, value: { question: { subject: WORDS.object, consequence, facts }, input: { email, reason } } };
  },
});

/** Whether the address's account is known gone, or was never there; a repeat of the erasure deletes one left standing. */
async function accountCleared(email: string): Promise<boolean> {
  try {
    await deleteAccountFor(email);
    return true;
  } catch (failed) {
    // The name alone: a failure in the sign-in store routinely carries the address.
    logger.error("erasure.account_not_deleted", undefined, { name: failed instanceof Error ? failed.name : "unknown" });
    return false;
  }
}

/**
 * The records go first, since an account deleted ahead of a refused erasure leaves a person who cannot sign in to ask
 * again; an account left standing answers not done, so that a second press repeats the erasure and reaches it.
 */
export const eraseAddress = action({
  lane: "admin",
  name: "eraseAddress",
  passkey: true,
  input: z.object({ ...IdentityPostErasureBody.shape, ...PAGE_HOLDER }),
  boxes: ["email"],
  run: async ({ email, reason }) => {
    await identityPostErasure({ email, reason });
    if (await accountCleared(email)) return { ok: true, value: undefined };
    return { ok: false, reason: SERVER_COPY.actAnswer.erasurePartial, warn: true };
  },
});
