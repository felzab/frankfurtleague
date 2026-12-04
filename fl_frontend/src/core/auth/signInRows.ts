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
export const MAIL_ROW_PREFIX = "sign-in-mail-";

/** The library's own prefix for an outstanding deletion token's row, whose value is the account's user id. */
export const DELETE_TOKEN_ROW_PREFIX = "delete-account-";

// The server's code for an insert a unique index refused; the driver exports no name for it.
export const DUPLICATE_KEY = 11000;

export class RemovalOutsideTransaction extends Error {
  override name = "RemovalOutsideTransaction";
}

/** What the bounds call on the store, narrowed to those calls so the instance's own context, typed by this league's options, fits. */
type BoundContext = {
  readonly adapter: Pick<DBTransactionAdapter, "count" | "delete">;
  readonly internalAdapter: Pick<AuthContext["internalAdapter"], "createVerificationValue">;
  readonly secret: string;
};

/**
 * Keyed under the library's own secret, never hashed plain: an address is guessable, so an unkeyed
 * digest is the address. Folded, so two spellings share one bound. The signed text names its purpose,
 * since the session cookie's signature is the same key over the bare token, and a posted address may be
 * any text: unprefixed, a counter's identifier could be the signature half of a cookie.
 */
export async function boundIdentifier(prefix: string, email: string, secret: string): Promise<string> {
  return `${prefix}${await makeSignature(`sign-in-bound:${asSignInIdentifier(email)}`, secret)}`;
}

/**
 * The row goes in before the count, so racing requests each count the other's; a refused event takes
 * its own back out, so hammering a closed bound never holds it past its window. Answers the admitted
 * row, or `null`.
 */
export async function withinBound(context: BoundContext, identifier: string, limit: number, windowMs: number): Promise<string | null> {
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
 * Whether a deletion link would mail past its address's hour: counted on the code's own rows, so the two mails
 * a signed-out visitor can ask for share one bound, and a capped one answers as if it were sent, never saying
 * whether the address is known. A signed-in start, the address change's, is bounded by the backend and may say so.
 */
export async function deletionLinkCapped(context: BoundContext, email: string): Promise<boolean> {
  const perAddress = await boundIdentifier(MAIL_ROW_PREFIX, email, context.secret);
  if ((await withinBound(context, perAddress, CODE_MAIL_LIMIT, CODE_MAIL_WINDOW_HOURS * HOUR_MS)) !== null) return false;

  logger.info("auth.deletion_link_capped");
  return true;
}

/**
 * Every row: a limit left unnamed is the adapter's default of 100, and a sign-in past it would be
 * missing from the list a holder searches for a device they do not know.
 */
export const EVERY_ROW = Number.MAX_SAFE_INTEGER;

/**
 * The sign-in store's rows of one address the library's own deletion leaves: its code row, its keyed count
 * of mails, and with an account its passkeys and outstanding deletion tokens. Both deletions call this, so
 * they reach the same rows.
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
        value: [`${CODE_ROW_PREFIX}${folded}`, await boundIdentifier(MAIL_ROW_PREFIX, folded, secret)],
      },
    ],
  });
  if (userId === null) return;

  await adapter.deleteMany({ model: "passkey", where: [{ field: "userId", value: userId }] });
  await adapter.deleteMany({
    model: "verification",
    where: [
      { field: "identifier", operator: "starts_with", value: DELETE_TOKEN_ROW_PREFIX },
      { field: "value", value: userId },
    ],
  });
}
