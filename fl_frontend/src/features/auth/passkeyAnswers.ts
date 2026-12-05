import { loadAuthClient } from "@/core/auth/browserClient";
import { isClosedCeremony, isRateRefusal, SIGN_IN_REFUSED } from "@/core/auth/refusalCodes";
import { ACCOUNT_COPY } from "@/core/copy/account";
import { PUBLIC_COPY } from "@/core/copy/public";
import { COPY } from "@/core/copy/shared";

import type { authClient } from "@/core/authClient";
import type { Copy } from "@/core/copy";

/** The code is read rather than typed, since the client declares it on the ceremony's arms alone. */
export type ClientRefusal = { readonly status?: number; readonly code?: unknown };

const UNANSWERED: ClientRefusal = {};

/** A rejection is answered as a refusal too, since from a press's handler it reaches no error boundary. */
export async function clientRefusal(
  call: (client: typeof authClient) => Promise<{ readonly error: ClientRefusal | null }>,
): Promise<ClientRefusal | null> {
  return loadAuthClient()
    .then(call)
    .then(
      (result) => result.error,
      () => UNANSWERED,
    );
}

export const refusalCode = (refusal: ClientRefusal): string | undefined => (typeof refusal.code === "string" ? refusal.code : undefined);

/** Only a refusal a retry would meet again is worded; every other is the shared failure line, and a cancelled one none. */
export function describeCeremonyRefusal(refusal: ClientRefusal): Copy | null {
  if (isClosedCeremony(refusal)) return null;
  if (isRateRefusal(refusal)) return COPY.shared.failure.tooManyAttempts;
  return refusalCode(refusal) === SIGN_IN_REFUSED ? PUBLIC_COPY.signIn.refusal.noRecord : COPY.shared.failure.unexpected;
}

/** The library's refusal of an enrolment from a session older than its `freshAge`. */
export const SESSION_NOT_FRESH = "SESSION_NOT_FRESH";

/**
 * The browser's refusal on an authenticator already holding one of the person's passkeys, which the set-up's options
 * name as `excludeCredentials`.
 */
const PREVIOUSLY_REGISTERED = "ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED";

const SET_UP_WORDED: ReadonlyMap<string, Copy> = new Map([
  [SESSION_NOT_FRESH, ACCOUNT_COPY.passkeys.signInTooOld],
  [PREVIOUSLY_REGISTERED, ACCOUNT_COPY.passkeys.alreadyOnDevice],
]);

export function describeSetUpRefusal(refusal: ClientRefusal): Copy | null {
  if (isClosedCeremony(refusal)) return null;
  if (isRateRefusal(refusal)) return COPY.shared.failure.tooManyAttempts;
  return SET_UP_WORDED.get(refusalCode(refusal) ?? "") ?? COPY.shared.failure.unexpected;
}
