"use client";

import { useState } from "react";

import { COPY } from "@/core/copy/shared";

import { Button } from "./Button";
import { ConfirmDialog } from "./ConfirmDialog";
import { actLabel } from "./dialogAct";
import { useLocked } from "./draftUnsaved";
import { FormFooter } from "./FormFooter";
import { toastAnswer } from "./Toast";
import { statusOf, useFormAction } from "./useFormAction";

import type { ActionAnswer, SaveQuestion } from "@/core/action";
import type { Copy } from "@/core/copy";
import type { ReactNode } from "react";
import type { ConfirmWords } from "./ConfirmDialog";
import type { ActWords, DoneVerb } from "./dialogAct";

/** An act that sends: its write, a refusal answering in the footer's status line and a done act in its toast. */
type Sending = {
  /** The act, whose verb and object name its button and whose verb words its toast once done. */
  act: ActWords<DoneVerb>;
  /** The done act's toast where its verb's done word does not say it, such as „Link gesendet“ for a link sent. */
  done?: Copy;
  /**
   * The write, which may answer `ask` where its own dry run owes a question, such as whom it mails: once the person
   * confirms it, the press is sent again with the question's `confirm`.
   */
  run: (confirm?: string) => Promise<ActionAnswer>;
  label?: never;
  press?: never;
  /** The question it asks before it runs; its button then carries the question's verb and tone. */
  confirm?: ConfirmWords<DoneVerb>;
};

/**
 * An act that writes nothing and runs at once, such as copying a link the section shows: a secondary button whose
 * outcome is its own toast, so the status line, which speaks of the section's writes, stays as it was.
 */
type AtOnce = { label: Copy; press: () => void; act?: never; done?: never; run?: never; confirm?: never };

export type SectionActItem = {
  /**
   * Why its write would refuse the record as it stands, or why the press cannot run yet, which the button says; `true`
   * where the editor's lock line already says it.
   */
  locked?: Copy | true;
} & (Sending | AtOnce);

const NO_INPUTS: ReadonlyArray<unknown> = [];

/** Whether the inputs hold what they held at the press, each compared as a hook's dependencies are. */
const sameInputs = (now: ReadonlyArray<unknown>, then: ReadonlyArray<unknown>) =>
  now.length === then.length && now.every((value, index) => Object.is(value, then[index]));

/**
 * What a press hands the one form action: the pressed act's `run`, its verb, the word its toast says once done, and
 * the token of the question confirmed, on the press sent again.
 */
type Press = { run: (confirm?: string) => Promise<ActionAnswer>; verb: DoneVerb; done: Copy; confirm?: string };

/** One act's button, behind its question where it asks one; its own component, since its lock is read by a hook. */
function ActButton({ item, isBusy, onPress }: { item: SectionActItem; isBusy: boolean; onPress: () => void }) {
  // A lock the lock line says wins over the unsaved draft's reason, since a save would not open it.
  const reason = useLocked(item.locked === true ? undefined : item.locked);
  const lock = item.locked === true ? true : reason;
  if (item.press !== undefined)
    return (
      <Button
        variant="secondary"
        label={item.label}
        locked={lock}
        onPress={item.press}
      />
    );
  const { confirm } = item;
  const label = actLabel(item.act);
  if (confirm === undefined)
    return (
      <Button
        variant="secondary"
        label={label}
        isBusy={isBusy}
        locked={lock}
        onPress={onPress}
      />
    );
  return (
    <ConfirmDialog
      question={confirm}
      done={item.done ?? COPY.shared.toast.done[confirm.verb]}
      onConfirm={() => {
        onPress();
        return item.run();
      }}
      trigger={{ label, locked: lock }}
    />
  );
}

/**
 * The acts of an editor's section, each sending its inputs through `run` outside the editor's form; its answer carries
 * no field fault, since inputs offering only what their write takes are refused only on a page gone stale.
 */
export function SectionAct({
  children,
  acts,
  inputs = NO_INPUTS,
}: {
  /** The acts' inputs: the kit's fields, each holding its own value for `run` to read. */
  children?: ReactNode;
  /** The section's acts, equal, none the main one, in the order they are read, which they keep at every width. */
  acts: readonly [...SectionActItem[], SectionActItem];
  /** The values the acts' `run` reads; none for acts taking no input. */
  inputs?: ReadonlyArray<unknown>;
}) {
  // One answer for every plain act, cleared as Next hides the page; a question's act runs inside its question, which
  // shows its refusal and says its done act in a toast, so its press only clears the line of the act before.
  const { answer, submit, reset, isPending } = useFormAction(
    async ({ run, done, confirm }: Press) => {
      const answered = await run(confirm);
      if (answered.ok) toastAnswer(answered, done);
      return answered;
    },
    { resetOnLeave: true },
  );
  // The inputs of the last press, whose refusal the line shows only while they still hold, and the act pressed.
  const [pressed, setPressed] = useState<{ on: ReadonlyArray<unknown>; at: number; press?: Press }>({ on: inputs, at: 0 });
  const isCurrent = sameInputs(inputs, pressed.on);
  const status = isCurrent ? statusOf(answer, false, isPending) : null;
  // A press held back for its question until the person answers it, one declined asked again only by a new press.
  const [declined, setDeclined] = useState<typeof answer>(null);
  const asked = answer !== null && !answer.ok && answer !== declined && isCurrent ? (answer.ask ?? null) : null;
  // The last question's words, kept while the dialog fades out.
  const [shown, setShown] = useState<{ question: SaveQuestion; verb: DoneVerb } | null>(null);
  if (asked !== null && pressed.press !== undefined && asked !== shown?.question) setShown({ question: asked, verb: pressed.press.verb });

  return (
    <>
      {children}
      <FormFooter
        place="section"
        status={status}>
        {acts.map((item, at) => (
          <ActButton
            key={at}
            item={item}
            isBusy={isPending && pressed.at === at}
            onPress={() => {
              // An act at once never calls this: its button runs it alone.
              if (item.run === undefined) return;
              const press = { run: item.run, verb: item.act.verb, done: item.done ?? COPY.shared.toast.done[item.act.verb] };
              setPressed({ on: inputs, at, press });
              if (item.confirm === undefined) submit(press);
              else reset();
            }}
          />
        ))}
      </FormFooter>
      {/* Mounted closed from the first render, since a held dialog mounted open is closed again by its own cleanup. */}
      <ConfirmDialog
        question={
          shown === null
            ? null
            : {
                verb: shown.verb,
                subject: shown.question.subject,
                consequence: shown.question.consequence,
                facts: shown.question.facts,
                tone: "primary",
              }
        }
        open={{
          isOpen: asked !== null,
          onOpenChange: (isOpen) => {
            if (!isOpen) setDeclined(answer);
          },
        }}
        // Sent through the section's own action, which shows its refusal on the section's line and toasts it done.
        onConfirm={() => {
          if (asked !== null && pressed.press !== undefined) submit({ ...pressed.press, confirm: asked.confirm });
        }}
      />
    </>
  );
}
