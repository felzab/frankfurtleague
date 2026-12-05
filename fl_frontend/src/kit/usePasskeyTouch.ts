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
 * Wraps an administrator's act so that its own press asks the passkey touch before the act runs, a person's running as
 * it stands, mounted with the page so that the sign-in client has loaded by that press.
 */
export function usePasskeyTouch(asked: boolean) {
  usePreloadedAuthClient(asked);

  const touch = async (): Promise<ActionAnswer<never> | null> => {
    try {
      const authClient = await loadAuthClient();
      const { error } = await authClient.signIn.passkey();
      if (error === null) return null;
      // The act did not run: a closed sheet says nothing, as the sign-in's does, the edge's limit on requests is a limit
      // on tries, and any other refusal reads the shared failure line, as the server's half answers it.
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
