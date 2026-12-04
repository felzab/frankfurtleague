import "server-only";

import { asSignInIdentifier } from "../emailAddress";
import { auth } from "./library";
import { PASSKEY_FACTOR } from "./sessionStamps";
import { EVERY_ROW, RemovalOutsideTransaction } from "./signInRows";

import type { Passkey } from "@better-auth/passkey";

export const renamePasskey = (id: string, name: string, requestHeaders: Headers) =>
  auth.api.updatePasskey({ body: { id, name }, headers: requestHeaders });

/**
 * The holder's passkeys, through the store's adapter by the user id a guard served. Never through
 * `auth.api.listPasskeys`, whose own session read slides the row from a render, which cannot write the
 * cookie.
 */
export async function passkeysOf(userId: string): Promise<Passkey[]> {
  const { adapter } = await auth.$context;
  // Enrolments made at once can pass the cap, and a passkey past the default 100 is a card nobody can remove.
  return adapter.findMany<Passkey>({ model: "passkey", where: [{ field: "userId", value: userId }], limit: EVERY_ROW });
}

/**
 * The folded address of every account holding a passkey, for the account sweep to judge each by its grant: a handful,
 * since only an administrator enrols one.
 */
export async function passkeyHolders(): Promise<string[]> {
  const { adapter } = await auth.$context;
  const passkeys = await adapter.findMany<{ userId: string }>({ model: "passkey", limit: EVERY_ROW });
  const userIds = [...new Set(passkeys.map(({ userId }) => userId))];
  // No passkey stands, so there is no holder to read.
  if (userIds.length === 0) return [];

  const holders = await adapter.findMany<{ email: string }>({
    model: "user",
    where: [{ field: "id", operator: "in", value: userIds }],
    limit: EVERY_ROW,
  });
  return holders.map(({ email }) => asSignInIdentifier(email));
}

/**
 * Deletes the passkeys of the account signing in at `address`, then the sessions they made, once the address's grant
 * has ended: a passkey is an administrator's factor alone. An address with no account holds neither. Its code sessions
 * stay, a person's now, which the grant's end has already taken the administration from.
 */
export async function deletePasskeysAt(address: string): Promise<void> {
  const { adapter, internalAdapter } = await auth.$context;
  const account = await internalAdapter.findUserByEmail(asSignInIdentifier(address));
  if (account === null) return;

  // The passkeys first, and no transaction: a passkey session whose row is gone is served by no guard, while a passkey
  // whose sessions went first still signs in.
  await adapter.deleteMany({ model: "passkey", where: [{ field: "userId", value: account.user.id }] });
  await adapter.deleteMany({
    model: "session",
    where: [
      { field: "userId", value: account.user.id },
      { field: "authFactor", value: PASSKEY_FACTOR },
    ],
  });
}

type PasskeyRemoval = "removed" | "last" | "absent";

/** One transaction around the count, the delete and the sign-out, so a failure part-way removes nothing. */
export async function removePasskey(holder: { readonly id: string }, id: string): Promise<PasskeyRemoval> {
  const { adapter } = await auth.$context;

  return adapter.transaction(async (held) => {
    // The adapter hands itself back where it opens no transaction, and there a failed sign-out would leave the
    // passkey gone and its sessions standing: refused rather than run piecemeal.
    if (held === adapter) throw new RemovalOutsideTransaction();

    // By the holder's id as well, so another account's identifier is absent rather than taken; by no
    // window, since enrolments at once can leave more rows than the cap.
    const removed = await held.findOne<{ credentialID: string }>({
      model: "passkey",
      where: [
        { field: "id", value: id },
        { field: "userId", value: holder.id },
      ],
    });
    if (removed === null) return "absent";
    // An administrator's last passkey is their only way into the administration, and only an administrator holds one.
    if ((await held.count({ model: "passkey", where: [{ field: "userId", value: holder.id }] })) <= 1) return "last";

    await held.delete({ model: "passkey", where: [{ field: "id", value: id }] });
    // In the delete's transaction, so a refusal above signs nobody out; by the credential the session
    // recorded, so the devices other passkeys or a code signed in stay.
    await held.deleteMany({
      model: "session",
      where: [
        { field: "userId", value: holder.id },
        { field: "passkeyCredentialId", value: removed.credentialID },
      ],
    });
    return "removed";
  });
}
