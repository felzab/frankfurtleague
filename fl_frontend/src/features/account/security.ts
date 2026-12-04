import "server-only";

import { getAuthenticatorName } from "@better-auth/passkey";

import { liveSessionsOf } from "@/core/auth/accountSessions";
import { passkeysOf } from "@/core/auth/passkeys";
import { endedByItsAccount, isWithinPersonLifetime } from "@/core/auth/sessionStamps";
import { ACCOUNT_COPY } from "@/core/copy/account";
import { COPY } from "@/core/copy/shared";

import type { Copy } from "@/core/copy";

/**
 * The person lifetime decides for an administrator too, since the person area admits their session that long, and a
 * row the account's last ending stamped, whose deletion failed, signs in nothing and is not counted.
 */
export async function devicesOf(served: { readonly user: { readonly id: string } & object }): Promise<number> {
  const rows = await liveSessionsOf(served.user.id);
  return rows.filter((row) => isWithinPersonLifetime(row) && !endedByItsAccount({ user: served.user, session: row })).length;
}

/** One passkey as its row shows it: never its public key or credential id, which no row draws. */
export type PasskeyRow = {
  readonly id: string;
  /** Its holder's name for it, else its maker's off the AAGUID, else the catalogue's „Passkey“. */
  readonly name: string;
  readonly dates: Copy;
  /** Whether the session the page runs in was made by it, which its removal then ends. */
  readonly thisDevice: boolean;
};

/**
 * The administrator's passkeys, oldest first, so a row keeps its place when another is added or renamed. Compared with the
 * session's credential on the server, so the credential id the session recorded never reaches the page.
 */
export async function heldPasskeysOf(served: {
  readonly user: { readonly id: string };
  readonly session: { readonly passkeyCredentialId?: unknown };
}): Promise<PasskeyRow[]> {
  const held = await passkeysOf(served.user.id);
  return held
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
    .map((row): PasskeyRow => ({
      id: row.id,
      name: row.name ?? getAuthenticatorName(row.aaguid) ?? COPY.shared.passkey,
      dates: ACCOUNT_COPY.passkeys.dates(row.createdAt),
      thisDevice: served.session.passkeyCredentialId === row.credentialID,
    }));
}
