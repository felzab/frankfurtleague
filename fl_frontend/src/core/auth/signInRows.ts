import "server-only";

import { makeSignature } from "better-auth/crypto";

import { now } from "../clock";
import { asSignInIdentifier } from "../emailAddress";
import { logger } from "../logging";
import { CODE_MAIL_LIMIT, CODE_MAIL_WINDOW_HOURS } from "../signInCode";
import { HOUR_MS } from "../timeUnits";

import type { AuthContext, DBTransactionAdapter } from "better-auth";

/** How the plugin names a sign-in code's row: its type, then the address, as its `toOTPIdentifier` builds it. */
export const CODE_ROW_PREFIX = "sign-in-otp-";

/** The same of an address change's two codes: the mailbox on file's, and the new one's, which its account's id precedes. */
const PREVIOUS_CODE_ROW_PREFIX = "email-verification-otp-";
const NEW_CODE_ROW_PREFIX = "change-email-otp-";

// The newest stamp this process gave a new sign-in code, which the next one's passes. Held in memory:
// one process serves the league, and a second would order only its own codes.
let lastCodeStamp = 0;

/** How far past its issue time a code's stamp may be moved: a clock set back never lengthens a code's life by more. */
const CODE_STAMP_SLACK_MS = 1000;

/**
 * A new code's stamp, strictly after every other this process gave: the plugin takes the newest stamp for
 * the live code and breaks a tie by nothing, so two codes issued inside one millisecond would leave either live.
 */
export function nextCodeStamp(issued: number): number {
  const stamp = issued <= lastCodeStamp && lastCodeStamp - issued < CODE_STAMP_SLACK_MS ? lastCodeStamp + 1 : issued;
  lastCodeStamp = stamp;
  return stamp;
}

// A prefix the plugin never writes, so these rows are told from its code rows by identifier alone,
// and an operator can clear every address's cap at once.
const MAIL_ROW_PREFIX = "sign-in-mail-";

/** The library's own prefix for an outstanding deletion token's row, whose value is the account's user id. */
export const DELETE_TOKEN_ROW_PREFIX = "delete-account-";

// The server's code for an insert a unique index refused; the driver exports no name for it.
export const DUPLICATE_KEY = 11000;

/** What the bounds call on the store, narrowed to those calls so the instance's own context, typed by this league's options, fits. */
type BoundContext = {
  readonly adapter: Pick<DBTransactionAdapter, "count" | "delete">;
  readonly internalAdapter: Pick<AuthContext["internalAdapter"], "createVerificationValue">;
  readonly secret: string;
};

/**
 * Keyed, since an unkeyed digest of a guessable address is the address, over text naming its purpose, since unprefixed
 * a posted address may be a session token and its counter's identifier the signature half of that session's cookie.
 */
async function boundIdentifier(prefix: string, email: string, secret: string): Promise<string> {
  return `${prefix}${await makeSignature(`sign-in-bound:${asSignInIdentifier(email)}`, secret)}`;
}

/**
 * The row goes in before the count, so racing requests each count the other's; a refused event takes its own back out,
 * so hammering a closed bound never holds it past its window.
 */
async function withinBound(context: BoundContext, identifier: string, limit: number, windowMs: number): Promise<string | null> {
  const own = await context.internalAdapter.createVerificationValue({
    identifier,
    value: "counted",
    expiresAt: new Date(now().getTime() + windowMs),
  });
  // Null only where a `verification.create.before` hook vetoes the row, which this league's hook never does.
  if (own === null) throw new Error("The sign-in bound's row was not stored.");

  const held = await context.adapter.count({
    model: "verification",
    where: [
      { field: "identifier", value: identifier },
      // Filtered here as well as swept by the library and by the TTL index: either can lag.
      { field: "expiresAt", operator: "gt", value: now() },
    ],
  });
  if (held <= limit) return own.id;

  await context.adapter.delete({ model: "verification", where: [{ field: "id", value: own.id }] });
  return null;
}

/**
 * Whether a mail asked for `email` would take its address past `CODE_MAIL_LIMIT`, this ask counted whatever the address
 * holds: a sign-in code and a deletion link count on the same rows, so the two mails a visitor can ask share one bound.
 */
export async function mailCapped(
  context: BoundContext,
  email: string,
  event: "auth.code_mail_capped" | "auth.deletion_link_capped",
): Promise<boolean> {
  const perAddress = await boundIdentifier(MAIL_ROW_PREFIX, email, context.secret);
  if ((await withinBound(context, perAddress, CODE_MAIL_LIMIT, CODE_MAIL_WINDOW_HOURS * HOUR_MS)) !== null) return false;

  logger.info(event);
  return true;
}

/**
 * No limit at all: a limit left unnamed is the adapter's default of 100, and a sign-in past it would be
 * missing from the list a holder searches for a device they do not know.
 */
export const NO_ROW_LIMIT = Number.MAX_SAFE_INTEGER;

/**
 * The sign-in store's rows of one address the library's own deletion leaves: its code rows, its keyed count of mails
 * asked, and with an account its passkeys, its outstanding deletion tokens and the code of a change it began.
 */
export async function deleteSignInRowsOf(
  adapter: Pick<DBTransactionAdapter, "deleteMany">,
  secret: string,
  address: string,
  userId: string | null,
): Promise<void> {
  const folded = asSignInIdentifier(address);
  await adapter.deleteMany({
    model: "verification",
    where: [
      {
        field: "identifier",
        operator: "in",
        value: [`${CODE_ROW_PREFIX}${folded}`, `${PREVIOUS_CODE_ROW_PREFIX}${folded}`, await boundIdentifier(MAIL_ROW_PREFIX, folded, secret)],
      },
    ],
  });
  if (userId === null) return;

  await adapter.deleteMany({ model: "passkey", where: [{ field: "userId", value: userId }] });
  await adapter.deleteMany({
    model: "verification",
    where: [{ field: "identifier", operator: "starts_with", value: `${NEW_CODE_ROW_PREFIX}${userId}:` }],
  });
  await adapter.deleteMany({
    model: "verification",
    where: [
      { field: "identifier", operator: "starts_with", value: DELETE_TOKEN_ROW_PREFIX },
      { field: "value", value: userId },
    ],
  });
}
