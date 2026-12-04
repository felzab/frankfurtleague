"use client";

import { loadAuthClient, usePreloadedAuthClient } from "@/core/auth/browserClient";
import { isClosedCeremony, isRateRefusal } from "@/core/auth/refusalCodes";
import { COPY } from "@/core/copy/shared";

import type { ActionAnswer } from "@/core/action";
import type { Copy } from "@/core/copy";

/** The touch's answer where its passkey sheet was closed: the act never ran, and nothing is said of it. */
const CLOSED: ActionAnswer<never> = { ok: false, closed: true };

const refusedWith = (reason: Copy): ActionAnswer<never> => ({ ok: false, reason });

/**
 * The passkey touch's browser half, the last step of an act on its fixed list: the person presses the act, answers any
 * dialog, presses the final button, and that press runs the act's dry run where it is given one, asks the touch once
 * the dry run passed, and then runs the act. So every input is typed, and every fault the server can name stands on
 * its field with the input kept, before the touch, whose session the action's lane admits for `PASSKEY_TOUCH_SECONDS`
 * alone (the lane's `passkey` slot). The prompt comes from the press, never an effect, which would ask a prompt nobody
 * pressed for. WebKit before Safari 17.4, on whichever macOS runs it, and before iOS and iPadOS 17.4 asked WebAuthn for
 * the press's user activation, which a dry run's round trip may spend; the owner supports none of those versions.
 *
 * Mounted with the page rather than with a dialog, so the client's chunk is here before the press. `asked` is whether
 * the page is an administrator's, which the page read; a person is asked nothing, as the lane admits them, and their
 * act runs once, with no dry run. It answers the wrapper an act's own press runs, given `{ dryRunFirst: true }` for an
 * act whose lane declares its dry run (`core/action.ts :: DryRunAction`): a refused dry run answers its refusal, the
 * touch never asked; the wrapped act answers as the act does, or, where the passkey did not answer, with the refusal,
 * the act never having run, which the caller shows as any refusal: a box or a one-shot form on its line, with what the
 * person typed, and a closed dialog in its toast; a sheet the person closed answers `closed`, which says nothing. The
 * caller's pending state holds through the browser's prompt, the act's button busy. Whose passkey answered is the
 * server's to judge: a page whose own session ended asks a prompt naming nobody, which any account's passkey answers,
 * and the act's lane refuses one signing in another account than the `holder` the act posts (`core/action.ts ::
 * anotherHolder`). The prompt itself cannot be narrowed to the holder's passkeys there: the library lists a session's
 * own alone, and none stands.
 *
 * A dialog asking its act closes for good before the touch is asked (`ConfirmDialog`, `Dialog`), a dialog of inputs
 * once its dry run passed, as an identity check is asked with no modal standing: a React Aria modal makes every element
 * outside it inert, a password manager's prompt drawn while it stands included, which then takes no press and no Escape.
 */
export function usePasskeyTouch(asked: boolean) {
  usePreloadedAuthClient(asked);

  const touch = async (): Promise<ActionAnswer<never> | null> => {
    try {
      const authClient = await loadAuthClient();
      const { error } = await authClient.signIn.passkey();
      if (error === null) return null;
      // The act did not run: a closed sheet says nothing, as the sign-in's does, the edge's limit on requests is a limit
      // on tries, and any other refusal reads the shared failure line, as the server's half answers an act its passkey
      // did not answer for.
      if (isClosedCeremony(error)) return CLOSED;
      return refusedWith(isRateRefusal(error) ? COPY.shared.failure.tooManyAttempts : COPY.shared.failure.unexpected);
    } catch {
      return refusedWith(COPY.shared.failure.unexpected);
    }
  };

  return <Payload, Value>(act: (payload: Payload, dryRun?: boolean) => Promise<ActionAnswer<Value>>, order?: DryRunFirst) => {
    if (!asked) return (payload: Payload) => act(payload);
    return async (payload: Payload): Promise<ActionAnswer<Value>> => {
      if (order !== undefined) {
        const judged = await act(payload, true);
        if (!judged.ok) return judged;
      }
      return (await touch()) ?? act(payload);
    };
  };
}

/** The order of an act whose lane declares its dry run: the dry run, then the touch, then the act. */
type DryRunFirst = { readonly dryRunFirst: true };
