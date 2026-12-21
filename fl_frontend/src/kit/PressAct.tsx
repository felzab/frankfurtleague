"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";

import { COPY } from "@/core/copy/shared";

import { Button } from "./Button";
import { actLabel } from "./dialogAct";
import { useLocked } from "./draftUnsaved";
import { toastAnswer } from "./Toast";
import { answering } from "./useFormAction";

import type { ActionAnswer } from "@/core/action";
import type { Copy } from "@/core/copy";
import type { ActWords, DoneVerb } from "./dialogAct";

/**
 * An act done at once on a press, with no question and no form, answered in a toast, a throw answered as every act of
 * the kit's is, so a lost answer never reaches the error boundary.
 */
export function usePressAct(done: Copy) {
  const router = useRouter();
  const [isBusy, startRunning] = useTransition();
  const press = <Value,>(act: () => Promise<ActionAnswer<Value>>) =>
    startRunning(async () => {
      toastAnswer(await answering(act, () => router.refresh())(undefined), done);
    });
  return { isBusy, press };
}

/**
 * An act done at once on a press of its own primary button, the act and what it posts coming as two, so a server page
 * hands a server action and its record's id straight in.
 */
export function PressAct<Payload, Value>({
  act,
  run,
  payload,
}: {
  act: ActWords<DoneVerb>;
  run: (payload: Payload) => Promise<ActionAnswer<Value>>;
  payload: Payload;
}) {
  const { isBusy, press } = usePressAct(COPY.shared.toast.done[act.verb]);
  // The unsaved draft's reason, which an editor alone provides.
  const locked = useLocked(undefined);
  return (
    <Button
      variant="primary"
      label={actLabel(act)}
      isBusy={isBusy}
      locked={locked}
      onPress={() => press(() => run(payload))}
    />
  );
}
