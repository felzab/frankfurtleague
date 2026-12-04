"use server";

import { refresh } from "next/cache";
import { headers } from "next/headers";

import { isAPIError } from "better-auth/api";
import { z } from "zod";

import { action, PAGE_HOLDER } from "@/core/action";
import { afterTheResponse } from "@/core/afterResponse";
import { notifyPasskey } from "@/core/auth/mails";
import { passkeysOf, removePasskey as removeHeldPasskey, renamePasskey as renameHeldPasskey } from "@/core/auth/passkeys";
import { COPY } from "@/core/copy/shared";

/* `disabledPaths` closes the plugin's management endpoints to HTTP alone, so these actions, each calling in process,
   are the whole of the surface. */

const PasskeyId = z.string().min(1).max(64);

/**
 * The name a holder gives a passkey. A bound nobody else sets: the plugin takes any non-empty string, and the name is
 * drawn in a row and in the browser's own prompt, where a longer one breaks both.
 */
const PASSKEY_NAME_MAX = 50;

/** The rename's one field, whose German the action's error map words. */
const PasskeyNameSchema = z.string().min(1).max(PASSKEY_NAME_MAX);

type Removed = "thisDevice" | "otherDevices";

/**
 * A session the removed passkey made is no session of a passkey the account holds, so it ends too; where that is this
 * device's, nothing renders again under the gone session, and the page leaves by a document load.
 */
export const removePasskey = action({
  lane: "person",
  claim: "account",
  passkey: true,
  name: "removePasskey",
  input: z.object({ id: PasskeyId, ...PAGE_HOLDER }),
  run: async ({ id }, { served }) => {
    // Read before the removal, which may end the session this request arrived with.
    const thisDevice = (await passkeysOf(served.user.id)).some(
      (row) => row.id === id && row.credentialID === served.session.passkeyCredentialId,
    );
    // A throw, the commit's among them, answers the shared failure line, and a press again is safe: a passkey already
    // removed answers as absent.
    const removal = await removeHeldPasskey({ id: served.user.id }, id);
    // The page read again shows the passkey gone, or the last one's removal locked.
    if (removal === "absent" || removal === "last") return { ok: false, reason: COPY.shared.failure.stale };

    const { email } = served.user;
    // Behind the response, so the mail's write counts as none of this action's.
    afterTheResponse(() => notifyPasskey("passkey_erased", email));
    if (thisDevice) return { ok: true, value: "thisDevice" satisfies Removed };
    refresh();
    return { ok: true, value: "otherDevices" satisfies Removed };
  },
});

/** The plugin checks the row is the caller's own, and a name hands no access over, so the rename stands off the touch's list. */
export const renamePasskey = action({
  lane: "person",
  claim: "account",
  name: "renamePasskey",
  input: z.object({ id: PasskeyId, name: PasskeyNameSchema, ...PAGE_HOLDER }),
  run: async ({ id, name }) => {
    try {
      await renameHeldPasskey(id, name, await headers());
    } catch (failed) {
      // A row gone and a row another person's alike, both refused before the plugin writes: to the holder a stale list.
      if (isAPIError(failed) && failed.statusCode < 500) return { ok: false, reason: COPY.shared.failure.stale };
      throw failed;
    }
    refresh();
    return { ok: true, value: undefined };
  },
});
