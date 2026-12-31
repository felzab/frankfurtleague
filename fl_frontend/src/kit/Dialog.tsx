"use client";

import { startTransition, useLayoutEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { Dialog as AriaDialog, DialogTrigger, Heading } from "react-aria-components/Dialog";
import { FormContext } from "react-aria-components/Form";
import { flushSync } from "react-dom";

import { textOf } from "@/core/copy";
import { COPY } from "@/core/copy/shared";

import { Button } from "./Button";
import { Callout } from "./Callout";
import { ConfirmDialog, TriggerButton } from "./ConfirmDialog";
import { actLabel } from "./dialogAct";
import { DialogOverlay, useFocusAfterTouch } from "./DialogOverlay";
import { Facts } from "./Facts";
import { FieldStack } from "./FieldStack";
import { dangerConsequence } from "./fieldStyles";
import { FormFooter } from "./FormFooter";
import { HeldForm } from "./HeldForm";
import { toastAnswer } from "./Toast";
import { tv } from "./tv";
import { answering, useFormAction } from "./useFormAction";
import { useOpenUntilHidden } from "./useOpenUntilHidden";
import { usePasskeyTouch } from "./usePasskeyTouch";
import { useNavigate } from "./WholePage";

import type { ActionAnswer } from "@/core/action";
import type { Copy } from "@/core/copy";
import type { ReactElement, ReactNode } from "react";
import type { HeldAct, Tone, Trigger } from "./ConfirmDialog";
import type { DialogAct, DialogDanger } from "./dialogAct";
import type { HeldOpen } from "./useOpenUntilHidden";

/** A route dialog's title, exported so that a server template can place React Aria's heading, a client module alone. */
export function DialogTitle({ text, className }: { text: Copy; className: string }) {
  return (
    <Heading
      slot="title"
      level={2}
      className={className}>
      {text}
    </Heading>
  );
}

/**
 * What a route dialog holds, read on the server: its title read but not drawn, its body, which is the page's own body,
 * and last its way on.
 */
export function RouteDialogBody({
  title,
  act,
  children,
}: {
  title: Copy;
  /** The way on, the kit's `Link` drawn as the primary button, or two of them, each as wide as the dialog, the primary first. */
  act: ReactElement;
  children: ReactNode;
}) {
  return (
    <>
      {/* Read, not drawn: the body's first block names the match by its two sides, which a drawn title would repeat. */}
      <DialogTitle
        text={title}
        className="sr-only"
      />
      {children}
      <div className="grid gap-3">{act}</div>
    </>
  );
}

/**
 * A page shown over the page it was opened from through Next's intercepting route, always open, since Next keeps a
 * departed route in a hidden `Activity`, which hides the overlay's portal and runs its effects' cleanup.
 */
export function RouteDialog({ children }: { children: ReactNode }) {
  const router = useRouter();
  // An intercepting route catches a client navigation alone, so the tab's history always holds the page beneath it.
  const close = () => router.back();
  const dialog = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const box = dialog.current;
    return () => {
      // Next hides a departed route rather than unmounting it, and the browser moves focus off a hidden element only
      // later, so the focus is released here for React Aria to give back to the element that opened the dialog.
      const focused = box?.ownerDocument.activeElement;
      if (focused instanceof HTMLElement && box?.contains(focused)) focused.blur();
    };
  }, []);
  return (
    <DialogOverlay
      width="form"
      isOpen
      isDismissable
      onOpenChange={(open) => {
        if (!open) close();
      }}>
      <AriaDialog
        ref={dialog}
        data-kit-focus
        className="relative grid gap-6">
        {/* Over whatever the first block draws in the box's corner. */}
        <div className="absolute -end-3 -top-3 z-10">
          <Button
            icon="close"
            label={COPY.shared.close}
            onPress={close}
          />
        </div>
        {children}
      </AriaDialog>
    </DialogOverlay>
  );
}

/**
 * A dialog's part ending its record, shaped as a row of an editor's danger box in a dialog's width, its hairlines
 * running out to both of the dialog's edges through the padding the box declares, as the pop-up's band does.
 */
const dialogDangerPart = tv({
  base: "-mx-(--dialog-padding) flex flex-wrap items-center gap-3 justify-self-stretch border-y border-border px-(--dialog-padding) py-4",
});

/**
 * The act ending the record a dialog edits, whose question makes the dialog inert beneath it, while `isClosed` closes
 * its button as the dialog's own act runs.
 */
function DangerRow({ danger, isClosed, onDone }: { danger: DialogDanger; isClosed: boolean; onDone: () => void }) {
  const { onConfirm, ...question } = danger.confirm;
  return (
    <div className={dialogDangerPart()}>
      <div className="grid min-w-0 flex-1 basis-28 text-sm">
        <span className="font-semibold">{danger.name}</span>
        {question.consequence !== undefined && <p className={dangerConsequence()}>{question.consequence}</p>}
      </div>
      {/* Its button says the verb alone, as an editor's danger row's does, so the part's name says what it acts on. */}
      <ConfirmDialog
        question={question}
        onConfirm={async () => {
          const answered = await onConfirm();
          // An update after the `await` commits outside the question's transition unless it opens one of its own.
          if (answered.ok) startTransition(onDone);
          return answered;
        }}
        trigger={{ label: COPY.shared.verb[question.verb], isDisabled: isClosed }}
      />
    </div>
  );
}

/** Whether a field holds the same values in the same order, a chosen file being the same file. */
const sameEntries = (one: readonly FormDataEntryValue[], other: readonly FormDataEntryValue[]) =>
  one.length === other.length && one.every((value, index) => value === other[index]);

/**
 * How many of a form's fields hold other values than they did in `opened`, the form as it opened, what it carries
 * unseen left out, since a fresh read under the dialog moves a record's version there and nobody typed it.
 */
function changedSince(opened: FormData | null, form: HTMLFormElement | null, carry: object) {
  if (opened === null || form === null) return 0;
  const now = new FormData(form);
  const names = new Set([...opened.keys(), ...now.keys()]);
  return [...names].filter((name) => !Object.hasOwn(carry, name) && !sameEntries(opened.getAll(name), now.getAll(name))).length;
}

/**
 * The dialog and its form, mounted anew at each opening so that a refusal never greets the next one, Escape and
 * „Zurück“ asking before they drop typed input and closed while the act runs, whose refusal is the dialog's to show.
 */
function ActDialog({
  title,
  label,
  done,
  run,
  leadsTo,
  send,
  opened,
  carry = {},
  lead,
  consequence,
  facts,
  mail,
  check,
  tone = "primary",
  locked,
  danger,
  rules,
  children,
}: Pick<
  DialogAct,
  "title" | "leadsTo" | "carry" | "lead" | "consequence" | "facts" | "mail" | "check" | "tone" | "locked" | "danger" | "rules" | "children"
> & {
  label: Copy;
  /** The done act's toast where its answer brings no note: its verb's done word. */
  done: Copy;
  opened: HeldOpen;
  /** The act's `run`, or for an act behind the passkey touch its dry run alone. */
  run: (formData: FormData) => Promise<ActionAnswer<unknown>>;
  /** Sends the inputs past this dialog once the dry run passed, closing it: an act behind the touch. */
  send: ((formData: FormData) => void) | null;
}) {
  const navigate = useNavigate();
  const close = () => opened.onOpenChange(false);
  const {
    form: held,
    refused,
    status,
    submit,
    isPending,
  } = useFormAction(
    async (formData: FormData) => {
      const answered = await run(formData);
      if (answered.ok && send !== null) send(formData);
      else if (answered.ok) {
        // A form's action runs in a transition, and an update after its `await` commits outside it.
        startTransition(close);
        toastAnswer(answered, done);
        // Replaced, so the browser's Back leaves the list rather than showing it as it stood before the act.
        if (leadsTo !== undefined) navigate(leadsTo, { replace: true, scroll: false });
      }
      return answered;
    },
    // The next opening draws this anew, which clears its answer.
    { resetOnLeave: false },
  );
  // The refusal standing as an input last changed, whose question was about the inputs as they were.
  const [outdated, setOutdated] = useState<typeof refused>(null);
  // What the server held the act back for, which stands until an input changes or the next answer, its press confirming it.
  const ask = refused === outdated ? undefined : refused?.ask;

  const form = useRef<HTMLFormElement>(null);
  // The inputs as the dialog opened, taken once its form stands, which a way out compares to count what it would lose.
  const opening = useRef<FormData | null>(null);
  useLayoutEffect(() => {
    if (opening.current === null && form.current !== null) opening.current = new FormData(form.current);
  });
  const [lost, setLost] = useState<number | null>(null);
  // Asked as every way out of an editor is.
  const leave = () => {
    const count = changedSince(opening.current, form.current, carry);
    if (count === 0) close();
    else setLost(count);
  };

  return (
    <DialogOverlay
      width="form"
      // A press outside never closes it: on a phone the dim is most of the screen, and a stray press would drop the input.
      isDismissable={false}
      isKeyboardDismissDisabled={isPending}
      isOpen={opened.isOpen}
      onOpenChange={(isOpen) => (isOpen ? opened.onOpenChange(true) : leave())}>
      <AriaDialog data-kit-focus>
        {/* A dialog opened from inside another form, such as an editor's section, is a form of its own: React Aria's
            `Form` would otherwise take the outer form's props from its context, the outer submit handler among them. */}
        <FormContext value={null}>
          {/* The one judged form, as every form's: a dialog opens on a hydrated press alone, so the held press is never
              its, but both passes end on its boxes as on any page's. */}
          <HeldForm
            ref={form}
            className="grid gap-6"
            {...held}
            // A locked button is no submit button, and a form without one still sends on Enter from a lone field.
            isBusy={isPending || locked !== undefined}
            rules={rules}
            carry={carry}
            onEdit={() => setOutdated(refused)}
            onSend={(formData) => {
              if (ask !== undefined) formData.set("confirm", ask.confirm);
              submit(formData);
            }}>
            <Heading
              slot="title"
              level={2}
              className="text-xl font-semibold">
              {textOf(title)}
            </Heading>
            {lead !== undefined && <p className="-mt-4 text-sm text-fg-muted">{textOf(lead)}</p>}
            <FieldStack>{children}</FieldStack>
            {danger !== undefined && (
              <DangerRow
                danger={danger}
                isClosed={isPending}
                onDone={close}
              />
            )}
            {consequence !== undefined && <p className="text-sm text-fg-muted">{consequence}</p>}
            {facts !== undefined && facts.length > 0 && <Facts facts={facts} />}
            {/* In a box of its own, so the group adds no margin to the form's one gap. */}
            {mail !== undefined && <div>{mail}</div>}
            {/* There from the first render, since a live region drawn with its first words is not reliably heard. */}
            <div
              role="status"
              className="empty:sr-only">
              {ask !== undefined && (
                <Callout
                  tone="warn"
                  title={ask.subject}
                />
              )}
            </div>
            {/* One item of the form's gap: a widget Cloudflare shows nothing in leaves no gap of its own. */}
            <div className="grid">
              {check}
              <FormFooter status={status}>
                <Button
                  variant="secondary"
                  label={COPY.shared.back}
                  isDisabled={isPending}
                  onPress={leave}
                />
                <Button
                  variant={tone}
                  type="submit"
                  label={label}
                  isBusy={isPending}
                  locked={locked}
                />
              </FormFooter>
            </div>
          </HeldForm>
        </FormContext>
        <ConfirmDialog
          question={
            lost === null
              ? null
              : { verb: "discard", subject: COPY.template.changes, consequence: COPY.template.changesLost(lost), tone: "danger" }
          }
          onClose={() => setLost(null)}
          onConfirm={close}
        />
      </AriaDialog>
    </DialogOverlay>
  );
}

type Opening<T extends Tone> =
  | {
      trigger: Trigger<T>;
      open?: never;
      transition?: never;
    }
  | ({
      /** The open state, held by the control that opens the dialog, such as a combo box's create entry. */
      open: HeldOpen;
      trigger?: never;
    } & HeldAct);

/**
 * One act done where its record shows, in a centred dialog, a touched act's passing dry run closing it before the
 * touch, since its modal makes the page inert and a password manager draws its prompt in the page.
 */
export function Dialog<T extends Tone = "primary">(props: DialogAct<T> & Opening<T>) {
  const { act, trigger, open, touch, run, transition, ...form } = props;
  const router = useRouter();
  const [isOpen, setOpen] = useOpenUntilHidden(open);
  const ownRun = useTransition();
  const [isRunning, startRun] = transition ?? ownRun;
  const touched = usePasskeyTouch(touch !== undefined);
  const touchSent = useFocusAfterTouch();
  const done = COPY.shared.toast.done[act.verb];
  // The touch's slot takes its act's dry run alone, so every touched dialog judges its input first, with the dialog
  // standing.
  const judgedRun = touch === undefined ? run : (formData: FormData) => run(formData, true);
  const sent = answering(touched(run), () => router.refresh());
  const send =
    touch === undefined
      ? null
      : (formData: FormData) => {
          // Closed at once, past the dry run's `await`, so React Aria lifts the modal's `inert` before the browser asks.
          flushSync(() => setOpen(false));
          touchSent();
          startRun(async () => toastAnswer(await sent(formData), done));
        };
  const label = actLabel(act);
  // Counted while rendering, as React's guide adjusts state to a changed prop: the count keys `ActDialog`.
  const [opening, setOpening] = useState(0);
  const [wasOpen, setWasOpen] = useState(isOpen);
  if (isOpen !== wasOpen) {
    setWasOpen(isOpen);
    if (isOpen) setOpening(opening + 1);
  }

  const overlay = (
    <ActDialog
      key={opening}
      {...form}
      carry={{ ...form.carry, ...touch }}
      label={label}
      done={done}
      opened={{ isOpen, onOpenChange: setOpen }}
      run={judgedRun}
      send={send}
    />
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
      <TriggerButton
        // A touched act runs after its dialog closed, so its trigger is where it shows busy.
        trigger={isRunning ? { ...trigger, isBusy: true } : trigger}
        tone={form.tone ?? "primary"}
      />
      {overlay}
    </DialogTrigger>
  );
}
