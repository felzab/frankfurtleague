import "server-only";

import { now } from "../clock";
import { PASSKEY_TOUCH_SECONDS, PERSON_LIFETIME } from "../sessionLifetimes";

import type { FLAuthFactor } from "../generated/client/types";
import type { Lifetime } from "../sessionLifetimes";

// The library's `freshAge`, which it holds both halves of a passkey enrolment to, measured from `createdAt`: a passkey
// outlives the session adding it, so a session borrowed for longer than this adds none.
export const FRESH_SIGN_IN_SECONDS = 5 * 60;

/** What made a session, stamped on its row, each a factor the backend publishes. */
export const PASSKEY_FACTOR = "passkey" satisfies FLAuthFactor;

/** A code mailed to the address: whoever holds the mailbox holds this factor. */
export const CODE_FACTOR = "code" satisfies FLAuthFactor;

export type AuthFactor = typeof PASSKEY_FACTOR | typeof CODE_FACTOR;

/** The session field naming, by `lineageOf`, the session a sign-in replaced. */
export const REPLACED_SESSION_FIELD = "replacedSession";

/** The account field holding when its sessions were last ended: every session made at or before it is no session. */
export const SESSIONS_ENDED_FIELD = "sessionsEndedAt";

/** As much of a session as the passkey touch judges: when it was made, and by which factor. */
export type SessionStamps = { readonly createdAt: Date; readonly authFactor?: unknown };

/**
 * Whether a session is the passkey touch as of `at`, now unless a caller judges an earlier moment: made by a passkey
 * sign-in no longer than `PASSKEY_TOUCH_SECONDS` before it, and not after it.
 */
export function isPasskeyTouch(session: SessionStamps, at: Date = now()): boolean {
  const elapsed = at.getTime() - session.createdAt.getTime();
  return session.authFactor === PASSKEY_FACTOR && elapsed >= 0 && elapsed < PASSKEY_TOUCH_SECONDS * 1000;
}

/**
 * Whether a session is young enough for the library's `freshAge`, which refuses a passkey enrolment past it: the one
 * judgement of it, so a page offers the enrolment exactly where the library takes it.
 */
export function isFreshForEnrolment(session: SessionStamps): boolean {
  return now().getTime() - session.createdAt.getTime() < FRESH_SIGN_IN_SECONDS * 1000;
}

/** Whether the account's sessions were ended at or after this one was made, whatever deleted or kept its row. */
export function endedByItsAccount({
  user,
  session,
}: {
  user: { readonly [SESSIONS_ENDED_FIELD]?: Date | null };
  session: { readonly createdAt: Date };
}): boolean {
  const ended = user[SESSIONS_ENDED_FIELD];
  // Turned round, so a date no comparison can read counts as ended.
  return ended !== null && ended !== undefined && !(session.createdAt > ended);
}

export function withinLifetime(session: { createdAt: Date; updatedAt: Date }, lifetime: Lifetime): boolean {
  const at = now().getTime();
  return at - session.updatedAt.getTime() < lifetime.idle && at - session.createdAt.getTime() < lifetime.absolute;
}

export function isWithinPersonLifetime(session: { createdAt: Date; updatedAt: Date }): boolean {
  return withinLifetime(session, PERSON_LIFETIME);
}
