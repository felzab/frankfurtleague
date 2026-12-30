"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { Dialog as AriaDialog, DialogTrigger, Heading } from "react-aria-components/Dialog";
import { Text } from "react-aria-components/Text";

import { COPY } from "@/core/copy/shared";

import { Button } from "./Button";
import { askingLook } from "./buttonStyles";
import { DialogOverlay, useFocusAfterTouch } from "./DialogOverlay";
import { Facts } from "./Facts";
import { StatusLine } from "./FieldParts";
import { toastAnswer } from "./Toast";
import { answering, answerLine } from "./useFormAction";
import { useOpenUntilHidden } from "./useOpenUntilHidden";
import { usePasskeyTouch } from "./usePasskeyTouch";

import type { ActionAnswer } from "@/core/action";
import type { Copy, Verb } from "@/core/copy";
import type { ReactElement } from "react";
import type { DoneVerb } from "./dialogAct";
import type { Fact } from "./Facts";
import type { IconName } from "./Icon";
import type { FormStatus } from "./useFormAction";

/** What an act answering nothing reads as: handed to the control that asked, which answers it where it stands. */
const HANDED: ActionAnswer<unknown> = { ok: true, value: undefined };

/** A question's words; `V` narrows its verb to those a toast can word as done where its holder needs it. */
export type ConfirmWords<V extends Verb = Verb> = {
  /** The act, which names the question and the button that does it. */
  verb: V;
  /** The record the act touches: „Passkey“ asks „Passkey löschen?“. */
  subject: Copy;
  /** One sentence built from the data, where the question does not already say it. */
  consequence?: Copy;
  /** What the sentence is about, as label and value rows under it, such as a move's old and new slot. */
  facts?: ReadonlyArray<Fact>;
  /** The kit's `MailRow`, where the act mails. */
  mail?: ReactElement;
  tone: Tone;
};

/** A question's or a dialog's tone: `danger` for an act that destroys, `primary` for any other. */
export type Tone = "danger" | "primary";

/**
 * The button opening a question or a dialog, drawn by it so that its look follows the act's tone, a destroying act
 * taking the outlined danger look and no `variant`.
 */
export type Trigger<T extends Tone = Tone> = {
  label: Copy;
  isBusy?: boolean;
  /** Why the act cannot run, `true` where the editor's lock line already says why. */
  locked?: Copy | true;
  leadingIcon?: IconName;
  isDisabled?: boolean;
} & ([T] extends ["danger"] ? { variant?: never } : { variant?: "primary" | "secondary" });

export function TriggerButton({ trigger, tone }: { trigger: Trigger; tone: Tone }) {
  const { label, isBusy, locked } = trigger;
  return (
    <Button
      variant={tone === "danger" ? askingLook(tone) : (trigger.variant ?? "secondary")}
      label={label}
      leadingIcon={trigger.leadingIcon}
      isDisabled={trigger.isDisabled}
      isBusy={isBusy}
      locked={locked}
    />
  );
}

type ActTransition = ReturnType<typeof useTransition>;

/** What opens the question: its own trigger, or a holder asking it, such as a form whose press asks first. */
type Opening<T extends Tone> =
  | {
      question: ConfirmWords & { tone: T };
      trigger: Trigger<T>;
      onClose?: never;
      transition?: never;
    }
  | ({
      /** What the holder asks, `null` while it asks nothing: the question stands while this does, its words outliving it. */
      question: ConfirmWords | null;
      /** The question is left or its act done, so its holder asks nothing any more. */
      onClose: () => void;
      trigger?: never;
    } & HeldAct);

/** What a holder of a question's or a dialog's open state may also hold: the act's running, lifted up to it. */
export type HeldAct = {
  /**
   * The holder's transition, which the act runs in so that the holder shows it running, since a touched act runs after
   * its question closed and a held one draws no trigger to show it on.
   */
  transition?: ActTransition;
};

type Confirming = {
  /**
   * The act, whose refusal or throw keeps the question open with its line, while an act answering nothing closes it
   * silently, since the control that asked answers it.
   */
  onConfirm: () => void | Promise<void> | Promise<ActionAnswer<unknown>>;
};

/**
 * Who words a done act's toast where its answer brings no note, an act answering nothing taking no touch, since a
 * refused touch answers after the question closed and only a toast is left to say it.
 */
type DoneWord =
  | { question: { verb: DoneVerb } | null; done?: never }
  | { done: Copy }
  | { onConfirm: () => undefined | Promise<undefined>; done?: never; touch?: never };

/** The done words by verb, read where the props' type has already tied a toasting act to a verb holding one. */
const DONE_WORDS: Readonly<Partial<Record<Verb, Copy>>> = COPY.shared.toast.done;

/** The passkey touch asked ahead of `onConfirm`, which posts the address the server holds the touch to. */
type Touch = { touch?: true };

/** A question as the part asking it is handed it, before that part opens it its own way: its words and its act. */
export type ConfirmQuestion = ConfirmWords<DoneVerb> & Confirming & Touch;

type ConfirmDialogProps<T extends Tone> = Confirming & DoneWord & Touch & Opening<T>;

/**
 * The question before an act that cannot be undone, a touched act closing it before the touch, since its modal makes
 * the page inert and a password manager draws its prompt in the page.
 */
export function ConfirmDialog<T extends Tone>(props: ConfirmDialogProps<T>) {
  const { trigger, question, onClose, onConfirm, touch } = props;
  const router = useRouter();
  const [isOpen, setOpen] = useOpenUntilHidden(
    onClose && {
      isOpen: question !== null,
      onOpenChange: (next) => {
        if (!next) onClose();
      },
    },
  );
  // The last question asked, whose words stand while the closed dialog fades.
  const [asked, setAsked] = useState(question);
  if (question !== null && question !== asked) setAsked(question);
  const words = question ?? asked;
  const ownAct = useTransition();
  const [isBusy, startAct] = props.transition ?? ownAct;
  const [refusal, setRefusal] = useState<FormStatus>(null);
  // A refusal is reset while rendering whenever the question closes or opens, since an answer still on its way when the
  // page hid the question arrives after it closed.
  const [wasOpen, setWasOpen] = useState(isOpen);
  if (isOpen !== wasOpen) {
    setWasOpen(isOpen);
    setRefusal(null);
  }
  const touched = usePasskeyTouch(touch !== undefined);
  const touchSent = useFocusAfterTouch();
  const act = answering(
    touched(async () => (await onConfirm()) ?? HANDED),
    () => router.refresh(),
  );

  const confirm = (verb: Verb) => {
    const done = props.done ?? DONE_WORDS[verb];
    // An act handed to the control that asked raises no toast of the question's, since that control answers it.
    const toast = (answer: ActionAnswer<unknown>) => {
      if (answer !== HANDED && done !== undefined) toastAnswer(answer, done);
    };
    if (touch !== undefined) {
      // Closed in the press, outside the transition whose updates wait for the whole act, so that React lifts the
      // modal's `inert` before the touch's first `await` resumes and the browser asks.
      setOpen(false);
      touchSent();
      startAct(async () => toast(await act(undefined)));
      return;
    }
    startAct(async () => {
      setRefusal(null);
      const answer = await act(undefined);
      // An update after the `await` commits outside the transition unless it opens one of its own.
      startAct(() => {
        if (answer.ok) setOpen(false);
        else setRefusal(answerLine(answer));
      });
      // A refusal stands in the question's own line.
      if (answer.ok) toast(answer);
    });
  };

  const facts = words?.facts ?? [];
  const overlay = words !== null && (
    <DialogOverlay
      width="question"
      isOpen={isOpen}
      isKeyboardDismissDisabled={isBusy}
      onOpenChange={setOpen}>
      <AriaDialog
        role="alertdialog"
        data-kit-focus
        className="grid gap-6">
        <Heading
          slot="title"
          level={2}
          className="text-base font-semibold">
          {COPY.shared.question(words.subject, words.verb)}
        </Heading>
        {/* The description slot, which the alert dialog names as its `aria-describedby`, so the sentence and its facts
            are read with the title. */}
        {(words.consequence !== undefined || facts.length > 0) && (
          <Text
            slot="description"
            elementType="div"
            className="grid gap-6">
            {words.consequence !== undefined && <p className="text-sm text-fg-muted">{words.consequence}</p>}
            {facts.length > 0 && <Facts facts={facts} />}
          </Text>
        )}
        {/* In a box of its own, so the group adds no margin to the question's one gap. */}
        {words.mail !== undefined && <div>{words.mail}</div>}
        {/* The refusal stands above the acts at every width, since beside them the question's narrow box wraps it to a
            word a line. */}
        <div className="grid gap-3">
          <StatusLine
            status={refusal}
            placement="column"
          />
          <div className="flex justify-end gap-3 max-lg:flex-col-reverse">
            <Button
              variant="secondary"
              label={COPY.shared.back}
              isDisabled={isBusy}
              onPress={() => setOpen(false)}
            />
            <Button
              variant={words.tone}
              label={COPY.shared.verb[words.verb]}
              isBusy={isBusy}
              onPress={() => confirm(words.verb)}
            />
          </div>
        </div>
      </AriaDialog>
    </DialogOverlay>
  );
  if (trigger === undefined) return overlay;
  return (
    <DialogTrigger
      isOpen={isOpen}
      // A locked act's press answers with its reason alone, its button kept one element as the lock comes and goes, so
      // the focus it holds stays on it.
      onOpenChange={(next) => {
        if (trigger.locked === undefined) setOpen(next);
      }}>
      {words !== null && (
        <TriggerButton
          // A touched act runs after its question closed, so its trigger is where it shows busy.
          trigger={touch !== undefined && isBusy ? { ...trigger, isBusy } : trigger}
          tone={words.tone}
        />
      )}
      {overlay}
    </DialogTrigger>
  );
}
