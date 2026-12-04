"use client";

import { createContext, useContext, useLayoutEffect, useRef, useState } from "react";

import { COPY } from "@/core/copy/shared";
import { IDEMPOTENCY_KEY_FIELD } from "@/core/idempotencyKey";
import { TURNSTILE_FIELD } from "@/core/turnstileToken";

import { Button } from "./Button";
import { ClassicPage, ClassicTitle, mailedCard } from "./ClassicPage";
import { ConfirmDialog } from "./ConfirmDialog";
import { FieldStack } from "./FieldStack";
import { FocusOnArrival } from "./FocusOnArrival";
import { FormFooter } from "./FormFooter";
import { HeldForm } from "./HeldForm";
import { StatusCardBody } from "./StatusCard";
import { useBotCheck } from "./useBotCheck";
import { statusOf, useFormAction } from "./useFormAction";
import { usePasskeyTouch } from "./usePasskeyTouch";

import type { ActionAnswer } from "@/core/action";
import type { BoxRules } from "@/core/boxRules";
import type { Copy, Verb } from "@/core/copy";
import type { ReactElement, ReactNode } from "react";
import type { StatusCardProps, WayOn } from "./StatusCard";

/** The end a one-shot form reaches: the status page that replaces it, as the server words it, so its way on is a link. */
export type EndState = Omit<StatusCardProps, "next"> & { next: WayOn };

/** Which of the form's acts was pressed: the main one, or the refusal before it. */
type ActKind = "primary" | "secondary";

/**
 * The refusal of what the link offers, an objection or a decline, by the question it asks before it sends: its verb,
 * which names its button, the record it ends, and one sentence of what it does.
 */
type Refusal = { verb: Verb; subject: Copy; consequence: Copy };

/**
 * The main act and, where the link's offer can be refused, the refusal beside it, or the refusal alone; `destroys` takes
 * the danger fill and no dialog, since the page is its own question.
 */
export type OneShotActs = { primary: Copy; destroys?: true; refusal?: Refusal } | { primary?: never; destroys?: never; refusal: Refusal };

/** The field the pressed act posts under, beside the form's own, which the page's action reads by this name. */
const ACT_FIELD = "act";

/** The server action a one-shot form posts to: its fields by name, the values the page carries, and the act pressed. */
export type OneShotRun = (formData: FormData) => Promise<ActionAnswer<EndState>>;

/** Where a one-shot form hands the end its action reached, to the boundary holding it above the page's state. */
const AnsweredEnd = createContext<((end: EndState) => void) | null>(null);

/**
 * The one-shot's end, held above the page's state, since a done action renders the page again and React keeps a
 * component's state only while it stays at its place in the tree.
 */
export function OneShotEnd({ children }: { children: ReactNode }) {
  const [end, setEnd] = useState<EndState | null>(null);
  // The end opens at the page's top, before it is painted: the long form it replaces leaves the window scrolled to its
  // foot, and the title's focus scrolls only as far as the title needs, leaving the card's top under the site header.
  useLayoutEffect(() => {
    if (end !== null) window.scrollTo(0, 0);
  }, [end]);
  if (end !== null) {
    const { title, ...card } = end;
    return (
      // The status template's page, the card inside it taking the focus: an element around the page itself would
      // stand above its fade, which React then never starts.
      <ClassicPage width="card">
        <FocusOnArrival>
          <StatusCardBody
            {...card}
            title={<ClassicTitle text={title} />}
          />
        </FocusOnArrival>
      </ClassicPage>
    );
  }
  return <AnsweredEnd value={setEnd}>{children}</AnsweredEnd>;
}

/**
 * A page whose form is sent once and whose outcome replaces it; the form holds its refusal question's open state, since a
 * question's own trigger draws the outlined look, which a mailed page's acts never take.
 */
export function OneShotForm({
  head,
  run,
  acts,
  carry = {},
  touch,
  botCheck,
  replays = false,
  boxes = false,
  note,
  describedBy,
  rules,
  children,
}: {
  /** What stands above the fields: the page's title and what the person answers. */
  head: ReactElement;
  run: OneShotRun;
  /** What the browser's pass holds the fields to: the main act's lane's rules, read on the server. */
  rules: BoxRules;
  acts: OneShotActs;
  /** What the form posts beside its fields, unseen: the token the page's link carries. */
  carry?: Readonly<Record<string, string>>;
  /**
   * The main act asks the passkey touch for the one account `holder` names, and the form takes no bot check, whose wait
   * would lose the press the prompt needs.
   */
  touch?: { holder: string };
  /** The bot check's public key, on a form whose action declares the check. */
  botCheck?: { siteKey: string };
  /**
   * Posts a replay key, the last press's where both post the same, so a retry finds the first press, and a new one where
   * any field changed, since a key never stands for two different requests.
   */
  replays?: boolean;
  /** The form's fields stand in `Section` boxes, which fill the column, and no card. */
  boxes?: boolean;
  /** A sentence the press rests on, at the footer's start beside the acts, such as where a confirmation goes. */
  note?: ReactNode;
  /** The id of the words that describe the acts to a screen reader, such as `note`'s own, read with each act's name. */
  describedBy?: string;
  /** The form's fields, the kit's, each with its `name`. */
  children?: ReactNode;
}) {
  const answered = useContext(AnsweredEnd);
  const touched = usePasskeyTouch(touch !== undefined);
  const posted = touch === undefined ? carry : { ...carry, holder: touch.holder };
  const check = useBotCheck({ siteKey: botCheck?.siteKey ?? null, size: "flexible" });
  const { answer, submit, block, isBlocked, isPending } = useFormAction(
    async (formData: FormData) => {
      // Inside the action, so the wait for Cloudflare's token shows as the press running, and the check's own sentence
      // answers as any refusal does.
      if (botCheck !== undefined) {
        const request = await check.takeToken();
        if ("sentence" in request) return { ok: false, reason: request.sentence };
        formData.set(TURNSTILE_FIELD, request.token);
      }
      // The refusal posts without the touch: an objection hands nothing over.
      const reached = await (formData.get(ACT_FIELD) === "primary" ? touched(run) : run)(formData);
      // Handed up before the answer settles here: the same response may already have replaced this form.
      if (reached.ok) answered?.(reached.value);
      return reached;
    },
    { resetOnLeave: false },
  );
  // What the last press posted and the key it carried, read again by every press however often the page reads again.
  const lastSent = useRef<{ posted: string; key: string } | null>(null);
  const form = useRef<HTMLFormElement>(null);
  const [pressed, setPressed] = useState<ActKind>("primary");
  // The refusal's question, and the press it waits on: the form's fields as the press left them, and the act it posts as.
  const [asked, setAsked] = useState<{ formData: FormData; act: ActKind } | null>(null);
  const [isAsking, setAsking] = useState(false);

  // The end stands in `OneShotEnd`, in this form's place.
  if (answer?.ok === true) return null;

  const refused = answer;
  const status = statusOf(refused, isBlocked, isPending);

  /** Compares the posted data rather than a change event, since a select's choice reaches the form as no event of its own. */
  const replayKeyFor = (formData: FormData) => {
    const posted = JSON.stringify([...formData]);
    if (lastSent.current?.posted !== posted) lastSent.current = { posted, key: crypto.randomUUID() };
    return lastSent.current.key;
  };

  /** The refusal asks first: its press opens the question, whose own press sends what the refusal's press left. */
  const ask = (formData: FormData, act: ActKind) => {
    setAsked({ formData, act });
    setAsking(true);
  };

  const send = (formData: FormData, act: ActKind) => {
    setPressed(act);
    for (const [name, value] of Object.entries(posted)) formData.set(name, value);
    formData.set(ACT_FIELD, act);
    if (replays) formData.set(IDEMPOTENCY_KEY_FIELD, replayKeyFor(formData));
    submit(formData);
  };

  const footer = (
    <FormFooter
      place={boxes ? "row" : "strip"}
      status={status}
      note={note}>
      {acts.primary !== undefined && acts.refusal !== undefined && (
        <Button
          variant="quiet"
          label={COPY.shared.verb[acts.refusal.verb]}
          aria-describedby={describedBy}
          isBusy={isPending && pressed === "secondary"}
          onPress={() => {
            if (form.current !== null && !isPending) ask(new FormData(form.current), "secondary");
          }}
        />
      )}
      <Button
        variant={acts.destroys === true ? "danger" : "primary"}
        type="submit"
        label={acts.primary ?? COPY.shared.verb[acts.refusal.verb]}
        aria-describedby={describedBy}
        isBusy={isPending && pressed === "primary"}
      />
    </FormFooter>
  );
  // Mounted closed from the first render, since strict mode's cleanup on mount would close one mounted open.
  const question = acts.refusal !== undefined && (
    <ConfirmDialog
      question={{ verb: acts.refusal.verb, subject: acts.refusal.subject, consequence: acts.refusal.consequence, tone: "danger" }}
      open={{ isOpen: isAsking, onOpenChange: setAsking }}
      onConfirm={() => {
        if (asked !== null && !isPending) send(asked.formData, asked.act);
        // Handed to the form's own send, which answers on the form: the question raises no toast, so its verb needs no
        // done word.
        return undefined;
      }}
    />
  );
  const held = {
    ref: form,
    fieldErrors: refused?.fieldErrors,
    rules,
    onBlock: block,
    isBusy: isPending,
    onSend: (formData: FormData) => {
      // The refusal alone is the form's main act, and asks before it posts as one.
      if (acts.primary === undefined) ask(formData, "primary");
      else send(formData, "primary");
    },
  };

  if (boxes) {
    return (
      <ClassicPage width="form">
        {head}
        <HeldForm
          {...held}
          className="grid gap-6">
          {children !== undefined && <div className="grid gap-6">{children}</div>}
          {/* One item of the form's gap: a widget Cloudflare shows nothing in leaves no gap of its own. */}
          <div className="grid">
            {check.widget}
            {footer}
            {question}
          </div>
        </HeldForm>
      </ClassicPage>
    );
  }
  const card = mailedCard();
  return (
    <ClassicPage width="mailed">
      <HeldForm
        {...held}
        className={card.root()}>
        <div className={card.body()}>
          {head}
          {children !== undefined && <FieldStack>{children}</FieldStack>}
        </div>
        <div className={card.check()}>{check.widget}</div>
        {footer}
        {question}
      </HeldForm>
    </ClassicPage>
  );
}
