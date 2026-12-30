import "server-only";

import { connection } from "next/server";

import { isAPIError } from "better-auth/api";

import { now } from "../clock";
import { asSignInIdentifier } from "../emailAddress";
import { asRefusal } from "../errors";
import { auth, ownAddressChange, ownErasure } from "./library";
import { notifyAccountDeleted } from "./mails";
import { DELETE_TOKEN_ROW_PREFIX, deleteSignInRowsOf, NO_ROW_LIMIT } from "./signInRows";

import type { DeletionPress } from "./library";

/**
 * Whether an account signs in at `address`, which refuses an address change onto it as the library's own
 * `changeEmail` refuses one: joining it would hand one person's sign-in to another.
 */
export async function accountStandsAt(address: string): Promise<boolean> {
  const { internalAdapter } = await auth.$context;
  return (await internalAdapter.findUserByEmail(asSignInIdentifier(address))) !== null;
}

/**
 * What the sign-in store holds at `address`, counted for an erasure's confirmation: an address holding an account alone
 * holds no league record, so the backend's counts cannot say it holds anything.
 */
export async function accountHoldingsAt(address: string): Promise<{ account: number; passkeys: number }> {
  const { adapter, internalAdapter } = await auth.$context;
  const account = await internalAdapter.findUserByEmail(asSignInIdentifier(address));
  if (account === null) return { account: 0, passkeys: 0 };
  return { account: 1, passkeys: await adapter.count({ model: "passkey", where: [{ field: "userId", value: account.user.id }] }) };
}

/** Mails the signed-in person's own mailbox the first of the two codes that change their address. */
export const sendPreviousAddressCode = (email: string, requestHeaders: Headers) =>
  auth.api.sendVerificationOTP({ body: { email, type: "email-verification" }, headers: requestHeaders });

/** What a typed code of an address change came to; `spent` is a code tried too often, which the library deletes. */
export type AddressCode = "passed" | "wrong" | "spent" | "taken";

const CODE_REFUSALS: ReadonlyMap<unknown, AddressCode> = new Map<unknown, AddressCode>([
  ["INVALID_OTP", "wrong"],
  ["OTP_EXPIRED", "wrong"],
  ["TOO_MANY_ATTEMPTS", "spent"],
]);

/** The library's refusal as the code's answer, any other failure thrown on as it came. */
function refusedCode(failed: unknown): AddressCode {
  const refused = isAPIError(failed) ? CODE_REFUSALS.get(failed.body?.code) : undefined;
  if (refused === undefined) throw failed;
  return refused;
}

/**
 * Checks the code of the mailbox on file and mails the new one its own, or nothing where an account stands there, which
 * the answer never says.
 */
export async function provePreviousAddress(otp: string, newEmail: string, requestHeaders: Headers): Promise<AddressCode> {
  try {
    await auth.api.requestEmailChangeEmailOTP({ body: { newEmail, otp }, headers: requestHeaders });
    return "passed";
  } catch (failed) {
    return refusedCode(failed);
  }
}

/**
 * Checks the new mailbox's code and changes the address, the league's records first: a failure between the two leaves
 * the records at the new address, which signs in there to an account of its own.
 */
export async function changeOwnAddress(otp: string, newEmail: string, requestHeaders: Headers): Promise<AddressCode> {
  try {
    await ownAddressChange.run({ email: newEmail }, () => auth.api.changeEmailEmailOTP({ body: { newEmail, otp }, headers: requestHeaders }));
    return "passed";
  } catch (failed) {
    // The library names no code for an account opened there since the code went out.
    if (isAPIError(failed) && failed.body?.code === undefined && (await accountStandsAt(newEmail))) return "taken";
    return refusedCode(failed);
  }
}

/**
 * Mails the signed-in person a link to delete their account, through the library's own request: with a
 * sender set it mints the token and deletes nothing.
 */
export const requestAccountDeletion = (requestHeaders: Headers) => auth.api.deleteUser({ body: {}, headers: requestHeaders });

/**
 * What a mailed deletion link came to short of a throw: the account gone; the link refused, nothing erased; or the link
 * spent and the backend's erasure refused, nothing erased, which only a fresh link repairs.
 */
export type OwnAccountDeletion = "deleted" | "linkRefused" | "spentUnerased";

/**
 * A press that failed after the library spent its link, other than by the backend's refusal: the league's records may
 * stand erased or not, and the account deleted or not.
 */
export class DeletionOutcomeUnknown extends Error {
  override name = "DeletionOutcomeUnknown";

  constructor(cause: unknown) {
    super("The deletion failed after its link was spent.", { cause });
  }
}

/**
 * Whether a mailed deletion link still stands, whoever's it is: the library's own row for its token, unspent and short
 * of its expiry. Asked before any session, so a spent or lapsed link says so to whoever opens it, signed in or not.
 */
export async function erasureLinkStands(token: string): Promise<boolean> {
  // A render's wait for a real request ahead of both clocks, the library's cleanup of lapsed rows and `now()`: the page
  // reaches here past `cookies()` alone, which leaves the session's prerendered shell running on.
  await connection();
  const { internalAdapter } = await auth.$context;
  const row = await internalAdapter.findVerificationValue(`${DELETE_TOKEN_ROW_PREFIX}${token}`);
  return row !== null && row.expiresAt.getTime() > now().getTime();
}

/**
 * Completes a mailed deletion link for the session `requestHeaders` names, the library's hook erasing that person's
 * league records first.
 */
export async function deleteOwnAccount(token: string, requestHeaders: Headers): Promise<OwnAccountDeletion> {
  const press: DeletionPress = { linkSpent: false };
  try {
    // The completing endpoint, not `deleteUser` with the token: its own answer expires the session's cookie, which
    // `nextCookies` carries onto the action's, and a call that returns has deleted, no press passing a `callbackURL`.
    await ownErasure.run(press, () => auth.api.deleteUserCallback({ query: { token }, headers: requestHeaders }));
    return "deleted";
  } catch (failed) {
    if (!press.linkSpent) {
      // The library's own refusals alone: a token spent, lapsed or another account's -- spent all the same
      // -- or no session it reads. Nothing was erased or deleted for any of them.
      if (isAPIError(failed)) return "linkRefused";
      throw failed;
    }
    // The backend refused the erasure, its answer below 500 one its transaction wrote nothing behind: the link is spent
    // all the same. A 500 or higher may be a commit of unknown outcome (`unknown_outcome`).
    if (asRefusal(failed) !== null) return "spentUnerased";
    throw new DeletionOutcomeUnknown(failed);
  }
}

/**
 * Deletes the sign-in-store rows of `identifier`'s account and address in one transaction, telling the person where an
 * account went; a caller first establishes the league holds nothing of the address, erased or unreferenced.
 */
export async function deleteAccountFor(identifier: string): Promise<boolean> {
  const folded = asSignInIdentifier(identifier);
  const { adapter, secret } = await auth.$context;

  const deleted = await adapter.transaction(async (held) => {
    const account = await held.findOne<{ id: string }>({ model: "user", where: [{ field: "email", value: folded }] });
    if (account !== null) await held.deleteMany({ model: "session", where: [{ field: "userId", value: account.id }] });
    await deleteSignInRowsOf(held, secret, folded, account?.id ?? null);
    if (account !== null) await held.delete({ model: "user", where: [{ field: "id", value: account.id }] });

    return account !== null;
  });

  if (deleted) await notifyAccountDeleted(folded);
  return deleted;
}

/** Every account's folded address, past the library's default page of 100. */
export async function listAccounts(): Promise<string[]> {
  const { internalAdapter } = await auth.$context;
  return (await internalAdapter.listUsers(NO_ROW_LIMIT)).map((account) => asSignInIdentifier(account.email));
}
