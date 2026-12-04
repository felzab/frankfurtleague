"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { z } from "zod";

import { action, PAGE_HOLDER } from "@/core/action";
import { deleteOwnAccount, DeletionOutcomeUnknown } from "@/core/auth/accounts";
import { COPY } from "@/core/copy/shared";
import { logger } from "@/core/logging";
import { forgetMailedLink } from "@/core/mailedLink";
import { ROUTES } from "@/core/routes";
import { SERVER_COPY } from "@/core/serverCopy";
import { linkInvalid } from "@/kit/mailedLinkState";
import { TO_ACCOUNT } from "@/kit/StatusCard";

import type { LaneAnswer } from "@/core/action";
import type { EndState } from "@/kit/MailedPage";

export const eraseAccount = action({
  lane: "person",
  claim: "account",
  passkey: true,
  name: "eraseAccount",
  // The library's own token, which no backend schema publishes: one line of letters, digits, `-` and `_`.
  input: z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/), ...PAGE_HOLDER }),
  run: async ({ token }, { subject }): Promise<LaneAnswer<EndState>> => {
    // Refused before the library spends the link, so the same link completes after a handover.
    if (subject.records.admin_tier === "owner") {
      return { ok: false, reason: SERVER_COPY.refusalLine.owner_erasure };
    }

    let outcome: Awaited<ReturnType<typeof deleteOwnAccount>>;
    try {
      outcome = await deleteOwnAccount(token, await headers());
    } catch (failed) {
      if (!(failed instanceof DeletionOutcomeUnknown)) throw failed;
      // A fault past the spent link with its outcome unknown, so a press again is safe, the link being spent.
      logger.error("account.deletion_outcome_unknown", undefined, { name: failed.cause instanceof Error ? failed.cause.name : "unknown" });
      return { ok: false, reason: COPY.shared.failure.unexpected };
    }
    // Refused by the library, or spent on a press the backend's erasure refused: nothing was erased.
    if (outcome !== "deleted") {
      return { ok: true, value: linkInvalid(TO_ACCOUNT) };
    }

    await forgetMailedLink(ROUTES.accountErasure.path());
    // Next renders the posting page again after an action writes a cookie, and the session's is deleted, so a redirect
    // renders the destination alone.
    redirect(ROUTES.accountErased.path());
  },
});
