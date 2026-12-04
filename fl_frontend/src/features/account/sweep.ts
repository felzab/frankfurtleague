import "server-only";

import { deleteAccountFor, listAccounts } from "@/core/auth/accounts";
import { deletePasskeysAt, passkeyHolders } from "@/core/auth/passkeys";
import { asSignInIdentifier } from "@/core/emailAddress";
import { requestOf } from "@/core/errors";
import { addressChangeGetAddressChangeMoves, identityGetReferences } from "@/core/generated/client/sdk";
import { identityGetReferencesBodyIdentifiersMax } from "@/core/generated/zod/inputs";
import { logger } from "@/core/logging";
import { lookUpSignIn } from "@/core/signInGate";

/** What one pass did, by count and never by address: the scheduler's pass line is all that records it. */
type AccountSweepCount = {
  unreferenced: number;
  deleted: number;
  already_deleted: number;
  failed: number;
  /** The addresses holding no grant whose passkeys, and the sessions they made, the pass deleted. */
  passkeys_deleted: number;
  /** Passkey holders whose grant or owed carries went unread, or whose passkeys the pass could not delete. */
  passkeys_failed: number;
};

/**
 * A store that lists no account rejects, for the heartbeat to name, while a passkey listing that fails after the
 * accounts' step resolves as `error` beside what the pass did.
 */
export async function runAccountSweep(): Promise<{ count: AccountSweepCount; open: number; error?: unknown }> {
  const accounts = await listAccounts();
  const count: AccountSweepCount = { unreferenced: 0, deleted: 0, already_deleted: 0, failed: 0, passkeys_deleted: 0, passkeys_failed: 0 };

  // Batch by batch, each within the read's ceiling as the contract publishes it: a larger one, or an empty one, is
  // refused whole, every pass alike, and the sweep would then delete nothing ever after.
  for (let start = 0; start < accounts.length; start += identityGetReferencesBodyIdentifiersMax) {
    const batch = accounts.slice(start, start + identityGetReferencesBodyIdentifiersMax);
    let unreferenced: readonly string[];

    try {
      // A POST that reads, the addresses in the body: a query string would put them on the access line.
      ({ unreferenced } = await identityGetReferences({ identifiers: batch }));
    } catch (error) {
      // Kept, every one: an answer that never came says nothing about any address in it.
      count.failed += batch.length;
      logAccountFailure("account.references_failed", error, batch.length);
      continue;
    }

    count.unreferenced += unreferenced.length;
    // One at a time: each delete is a transaction of its own, and its ask is meant to come just before it.
    for (const address of unreferenced) {
      await deleteUnreferencedAccount(address, count);
    }
  }

  let holders: readonly string[];
  try {
    holders = await passkeyHolders();
  } catch (error) {
    // The accounts' counts stand: the scheduler records them beside the failure.
    return { count, open: count.failed, error };
  }
  const ungranted: string[] = [];
  for (const address of holders) {
    if (await holdsNoGrant(address, count)) ungranted.push(address);
  }
  if (ungranted.length > 0) await deletePasskeysWithoutGrant(ungranted, count);

  return { count, open: count.failed + count.passkeys_failed };
}

async function holdsNoGrant(address: string, count: AccountSweepCount): Promise<boolean> {
  try {
    // Kept on a read that fails: an unread grant says nothing about the address.
    const { admin_tier: grant } = await lookUpSignIn(address);
    return grant === null;
  } catch (error) {
    count.passkeys_failed += 1;
    logAccountFailure("account.passkeys_failed", error);
    return false;
  }
}

/**
 * An address a carry still owes to leave keeps its passkeys, since the effect moved its grant to the new address first,
 * and the passkeys go there with the account.
 */
async function deletePasskeysWithoutGrant(ungranted: readonly string[], count: AccountSweepCount): Promise<void> {
  let owed: ReadonlySet<string>;
  try {
    // After the grant reads, since the effect moves the grant and owes the carry in one transaction, and the first page
    // alone, since it holds over a thousand and a carry is owed for seconds as a rule.
    const { moves } = await addressChangeGetAddressChangeMoves();
    owed = new Set(moves.map(({ old }) => asSignInIdentifier(old)));
  } catch (error) {
    // Kept, every one: an unread list says nothing about which address a carry has yet to leave.
    count.passkeys_failed += ungranted.length;
    logAccountFailure("account.passkeys_failed", error, ungranted.length);
    return;
  }

  for (const address of ungranted) {
    if (owed.has(address)) continue;
    try {
      await deletePasskeysAt(address);
      count.passkeys_deleted += 1;
    } catch (error) {
      count.passkeys_failed += 1;
      logAccountFailure("account.passkeys_failed", error);
    }
  }
}

async function deleteUnreferencedAccount(address: string, count: AccountSweepCount): Promise<void> {
  try {
    // Asked again immediately before the delete rather than trusted from the batch: a record entered
    // since then keeps its account, and the race narrows to the seconds between this answer and the delete.
    const { unreferenced } = await identityGetReferences({ identifiers: [address] });
    if (!unreferenced.includes(address)) return;

    if (await deleteAccountFor(address)) count.deleted += 1;
    else count.already_deleted += 1;
  } catch (error) {
    count.failed += 1;
    logAccountFailure("account.delete_failed", error);
  }
}

/** The step and the error's name, never the address: a failure on this path routinely carries it. */
function logAccountFailure(
  event: "account.references_failed" | "account.delete_failed" | "account.passkeys_failed",
  error: unknown,
  batchSize?: number,
): void {
  logger.error(event, undefined, {
    name: error instanceof Error ? error.name : undefined,
    ...requestOf(error),
    count: batchSize,
  });
}
