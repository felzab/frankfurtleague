"use server";

import { cookies, headers } from "next/headers";

import { z } from "zod";

import { action } from "@/core/action";
import { afterTheResponse } from "@/core/afterResponse";
import { codeAskedCookie, codeMailCapped, sendSignInCode } from "@/core/auth/library";
import { COPY } from "@/core/copy/shared";
import { asSignInIdentifier } from "@/core/emailAddress";
import { logger } from "@/core/logging";

import { SignInAddressSchema } from "./schemas";

/**
 * Public, so any answer that told a member from a stranger would be a membership oracle, and reached from every page,
 * since an action resolves from a process-wide module map, so the bot check and the per-address cap bound it.
 */
export const handleSignIn = action({
  lane: "public",
  botCheck: true,
  name: "handleSignIn",
  // A malformed address is the box's to say, which a format check may do safely.
  input: z.object({ email: SignInAddressSchema }),
  run: async ({ email: typed }) => {
    // Read once and closed over: the callback below runs after this action has answered.
    const requestHeaders = await headers();

    // Folded and trimmed here, since the library folds case alone, so the code row, the mailed recipient, the gate and
    // the stored `user` row carry the one spelling every sign-in of that person carries.
    const email = asSignInIdentifier(typed);

    // Set in this response on every press, capped or not, since a code is taken only from the browser that asked for
    // it, so each round of a stranger's guesses costs an ask, which mails the person.
    const asked = await codeAskedCookie(email);
    (await cookies()).set(asked.name, asked.value, asked.options);

    // Counted before the gate, so a member and a stranger spend one hour alike, and left uncaught, so a store that
    // cannot count answers the shared failure line rather than a code reading as mailed.
    const capped = await codeMailCapped(email);
    // A capped press schedules no send, since the plugin writes a new code before its callback and would void the one
    // already mailed.
    if (capped) return { ok: false, reason: COPY.shared.failure.tooManyAttempts };

    // The rest of the call, behind the response: the code write, the gate and the send all sit in the
    // branch-dependent half, so no branch does any of it before the caller is answered.
    afterTheResponse(async () => {
      try {
        // No `request`, so the endpoint's own form-CSRF check never runs: what stands in its place is Next's
        // server-action origin check, which refuses an `Origin` other than the page's host.
        await sendSignInCode(email, requestHeaders);
      } catch (failed) {
        // Name only: an error on this path routinely carries the submitted address.
        logger.error("auth.sign_in_failed", undefined, { name: failed instanceof Error ? failed.name : "unknown" });
      }
    });

    // The one exit every address under its hour's cap takes, member or stranger, since a `return` above it that a
    // gate's answer could reach would tell the two apart.
    return { ok: true, value: email };
  },
});
