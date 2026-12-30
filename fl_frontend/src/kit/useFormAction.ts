"use client";

import { startTransition, useActionState, useLayoutEffect, useRef, useState } from "react";
import { unstable_isUnrecognizedActionError, unstable_rethrow, useRouter } from "next/navigation";

import { COPY } from "@/core/copy/shared";

import { isEdgeRefusal } from "./edgeRefusal";

import type { ActionAnswer } from "@/core/action";
import type { Copy } from "@/core/copy";

/**
 * Words a throw: one the frontend answered with the stale-page line and a fresh read, since the action may have written
 * first, and any other as the unexpected failure, reading nothing again.
 */
export function answering<Payload, Value>(
  action: (payload: Payload) => Promise<ActionAnswer<Value>>,
  refresh: () => void,
): (payload: Payload) => Promise<ActionAnswer<Value>> {
  return async (payload) => {
    try {
      return await action(payload);
    } catch (thrown) {
      // A redirect or a not-found is how the action leads on; React hands it to Next's boundary.
      unstable_rethrow(thrown);
      if (isEdgeRefusal(thrown)) return { ok: false, reason: COPY.shared.failure.tooManyAttempts };
      // React's Flight client sets `digest` only on an error the server's own answer carried, and an action Next does
      // not recognise means a newer build serves the page.
      const frontendAnswered =
        unstable_isUnrecognizedActionError(thrown) || (thrown instanceof Error && "digest" in thrown && typeof thrown.digest === "string");
      // Next turns a read the frontend cannot answer into a document load, putting the edge's error page over the form.
      if (!frontendAnswered) return { ok: false, reason: COPY.shared.failure.unexpected };
      refresh();
      return { ok: false, reason: COPY.shared.failure.stale };
    }
  };
}

/** An act's outcome as a hue: done, partly done (an answer's `warn`), or not done. */
export type AnswerTone = "success" | "warn" | "danger";

/**
 * An act's answer as the line saying it, the one rule from an answer to its tone and words, so a form's status line, a
 * question's line and a toast never word one answer two ways.
 */
export function answerLine(answer: ActionAnswer<unknown>, done: Copy = COPY.shared.saved): { tone: AnswerTone; text: Copy } {
  if (answer.ok) return { tone: answer.warn === true ? "warn" : "success", text: answer.note ?? done };
  return { tone: answer.warn === true ? "warn" : "danger", text: answer.reason ?? COPY.shared.failure.unexpected };
}

/**
 * A form's status line: its words and its tone, or nothing. `changes` is the editor's count of unsaved fields, which no
 * answer and no toast takes.
 */
export type FormStatus = { tone: "changes" | AnswerTone; text: Copy } | null;

/**
 * The status line of a send: nothing for a done answer, which its toast or an editor's save bar says, nor while a send
 * is on its way, the last answer being none to the press still running.
 */
export function statusOf(answer: ActionAnswer<unknown> | null, isBlocked: boolean, isPending: boolean): FormStatus {
  if (isBlocked) return { tone: "danger", text: COPY.template.checkFields };
  if (answer === null || answer.ok || isPending) return null;
  // A save held back for its question: the question says what, and nothing failed.
  if (answer.ask !== undefined) return null;
  // A passkey sheet the person closed: the act never ran, and nothing failed.
  if (answer.closed === true) return null;
  if (answer.fieldErrors === undefined) return answerLine(answer);
  // A reason beside the fields stands before their pointer, being said nowhere else, unless a box already says it.
  const { reason } = answer;
  const unsaid = reason !== undefined && !Object.values(answer.fieldErrors).includes(reason);
  return { tone: "danger", text: unsaid ? reason : COPY.template.checkFields };
}

type Step<Payload> = { kind: "send"; payload: Payload } | { kind: "reset" };

/**
 * The one way a browser form posts, every throw answering in the form's own status line, since `useActionState`'s
 * rejection would reach the nearest error boundary with nothing to say.
 */
export function useFormAction<Payload, Value = undefined>(
  action: (payload: Payload) => Promise<ActionAnswer<Value>>,
  { resetOnLeave }: { resetOnLeave: boolean },
) {
  const router = useRouter();
  // The browser kept the send back for a field's own rule; cleared by the next send.
  const [isBlocked, setBlocked] = useState(false);
  const [answer, dispatch, isPending] = useActionState<ActionAnswer<Value> | null, Step<Payload>>(
    async (_previous, step) => (step.kind === "reset" ? null : answering(action, () => router.refresh())(step.payload)),
    null,
  );

  // Read by the cleanup below, which closes over the first render's values.
  const shown = useRef(false);
  useLayoutEffect(() => {
    shown.current = answer !== null;
  });

  // Next keeps a page the person left in a hidden `Activity`, so a „Gespeichert“ shown would greet a later visit.
  useLayoutEffect(
    () => () => {
      if (resetOnLeave && shown.current) startTransition(() => dispatch({ kind: "reset" }));
    },
    [resetOnLeave, dispatch],
  );

  const refused = answer !== null && !answer.ok ? answer : null;
  const submit = (payload: Payload) => {
    setBlocked(false);
    startTransition(() => dispatch({ kind: "send", payload }));
  };

  return {
    /** The last answer, `null` before the first send and after a reset. */
    answer,
    /** The last answer where it is a refusal. */
    refused,
    status: statusOf(refused, isBlocked, isPending),
    /** What a `HeldForm` sending through this takes. */
    form: { fieldErrors: refused?.fieldErrors, onBlock: () => setBlocked(true), isBusy: isPending, onSend: submit },
    /** Sends `payload`; the answer replaces the previous one once the action settles. */
    submit,
    /** Clears the answer, as after a discard. */
    reset: () => startTransition(() => dispatch({ kind: "reset" })),
    isPending,
  };
}
