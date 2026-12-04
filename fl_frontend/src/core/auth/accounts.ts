import "server-only";

import { connection } from "next/server";

import { isAPIError } from "better-auth/api";
import { MongoServerError } from "mongodb";

import { now } from "../clock";
import { asSignInIdentifier } from "../emailAddress";
import { asRefusal } from "../errors";
import { deleteEndedSessions } from "./accountSessions";
import { auth, ownErasure } from "./library";
import { notifyAccountDeleted } from "./mails";
import { SESSIONS_ENDED_FIELD } from "./sessionStamps";
import { DELETE_TOKEN_ROW_PREFIX, deleteSignInRowsOf, DUPLICATE_KEY, NO_ROW_LIMIT, RemovalOutsideTransaction } from "./signInRows";

import type { User } from "better-auth";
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

/** Where an address change's effect left the replaced address's account: moved, none there, or the new address holding its own. */
export type AccountCarry = "moved" | "none" | "taken";

/**
 * Moves the replaced address's account, passkeys included, to the new address and ends its sessions: the confirmed
 * link is the verification the library's own change of address mails, so this is that change's completing write.
 */
export async function carryAccount(previous: string, next: string): Promise<AccountCarry> {
  const { adapter, internalAdapter } = await auth.$context;
  try {
    // The stamp rides the same write, so no session opened at the replaced address is served at the new one; the
    // library's revocations each end only the requesting session, which no caller here holds.
    // Declared `Promise<User & T>`, yet `null` where no account holds the address or a hook refuses the write.
    // Widened by `as`: an annotation would be narrowed straight back to the declared type by the assignment.
    const account = (await internalAdapter.updateUserByEmail(asSignInIdentifier(previous), {
      email: asSignInIdentifier(next),
      emailVerified: true,
      [SESSIONS_ENDED_FIELD]: now(),
    })) as User | null;
    if (account === null) return "none";

    await deleteEndedSessions(adapter, account.id);
    return "moved";
  } catch (failed) {
    // `user_email_uidx` refusing an account opened at the new address since the change began: the new address signs in
    // to its own, the old one waits for the account sweep.
    if (failed instanceof MongoServerError && failed.code === DUPLICATE_KEY && "email" in (failed.keyPattern ?? {})) return "taken";
    throw failed;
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
    // A store opening no transaction hands the adapter back, and a failure part-way would leave an
    // account missing its sessions or its passkeys: refused rather than run piecemeal.
    if (held === adapter) throw new RemovalOutsideTransaction();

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
