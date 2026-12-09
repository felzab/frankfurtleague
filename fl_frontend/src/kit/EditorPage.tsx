"use client";

import { Fragment, useMemo, useRef } from "react";

import { COPY } from "@/core/copy/shared";

import { Callout } from "./Callout";
import { ConfirmDialog } from "./ConfirmDialog";
import { Dialog } from "./Dialog";
import { actLabel } from "./dialogAct";
import { ActScope } from "./DialogOverlay";
import { DraftUnsaved, useLocked } from "./draftUnsaved";
import { EditorBar } from "./EditorBar";
import { dangerConsequence } from "./fieldStyles";
import { FormClosed } from "./formClosed";
import { HeldForm } from "./HeldForm";
import { formColumn, RailPage } from "./RailFrame";
import { dangerRow, editorHead, lockSlot, Section } from "./Section";
import { byBox } from "./useEditor";

import type { BoxRules } from "@/core/boxRules";
import type { Copy, LockReason } from "@/core/copy";
import type { Route } from "next";
import type { ReactElement } from "react";
import type { CalloutProps } from "./Callout";
import type { ChipProps } from "./Chip";
import type { ConfirmQuestion } from "./ConfirmDialog";
import type { DialogAct } from "./dialogAct";
import type { PageTitle } from "./RailFrame";
import type { Editor, EditorValue } from "./useEditor";

/** One of an editor's sections, in the order the person's task takes them. */
export type EditorSection = {
  id: string;
  title: Copy;
  fields: ReactElement;
};

/**
 * A part of an editor that draws its own boxes, placed bare in the sections' column, where a section's box around it
 * would stand as a box in a box.
 */
type EditorBlock = { id: string; block: ReactElement };

export type EditorPart = EditorSection | EditorBlock;

/**
 * An irreversible or retiring act, which stands as one row in an editor's danger box, its button asking before it
 * acts: a question, or a dialog where the act takes inputs first, such as an exit's route, reason and day.
 */
export type DangerAct = {
  name: Copy;
  /** Under the name, the sentence of consequence its question carries, none where the question already says it. */
  consequence?: Copy;
  /** Why the act cannot run on the record as it stands, which the page read, the button saying why. */
  locked?: Copy;
} & (
  | {
      /**
       * The question its button opens, a touched act asking from the question's own button, since an administrator
       * signs in by passkey alone and so always holds one.
       */
      confirm: ConfirmQuestion;
      dialog?: never;
    }
  | {
      /** The dialog its button opens; the button carries the dialog's act and its tone. */
      dialog: DialogAct & { tone: "danger" };
      confirm?: never;
    }
);

function DangerRow({ act }: { act: DangerAct }) {
  const locked = useLocked(act.locked);
  let button: ReactElement;
  // Its button says the verb alone, „Löschen“, so the row's name says what it acts on, as a list row's does.
  if (act.dialog === undefined) {
    const { onConfirm, touch, ...question } = act.confirm;
    button = (
      <ConfirmDialog
        question={question}
        onConfirm={onConfirm}
        touch={touch}
        trigger={{ label: COPY.shared.verb[question.verb], locked }}
      />
    );
  } else
    button = (
      <Dialog
        {...act.dialog}
        trigger={{ label: actLabel(act.dialog.act), locked }}
      />
    );
  return (
    <div className={dangerRow()}>
      <div className="grid min-w-0 flex-1 text-sm">
        <span className="font-semibold">{act.name}</span>
        {act.consequence !== undefined && <p className={dangerConsequence()}>{act.consequence}</p>}
      </div>
      {button}
    </div>
  );
}

/**
 * The editor template, with no „Abbrechen“, since the frame's „‹ Zurück“ asks before it drops unsaved changes, and a
 * lock line whose place stands in every state, so that nothing under the title moves as a lock comes or goes.
 */
export function EditorPage<Values extends Record<string, EditorValue>>({
  title,
  chip,
  flag,
  lead,
  link,
  editor,
  rules,
  requiredOf,
  barText,
  sections,
  danger,
  locks = [],
  closed,
  callout,
}: {
  /** What the browser's pass holds the fields to: the save's lane's rules, read on the server. */
  rules: BoxRules;
  /**
   * The fields the draft needs filled beside those rules that stand empty, by their names, where one field asks for a
   * value once another holds one, as a booking's price beside its venue: the save's own judgement of the draft.
   */
  requiredOf?: (values: { readonly [Box in keyof Values]: Values[Box] | null }) => readonly (keyof Values)[];
  title: PageTitle;
  chip?: ChipProps;
  /** What that status leaves unsaid, after it. */
  flag?: ChipProps;
  /**
   * The Vorschau: one line under the title saying a fact about the record as it is stored, never the unsaved changes,
   * which the bar's status line counts.
   */
  lead?: Copy;
  /** The way to the record's public page in the strip, such as a match's own page, once the record has one. */
  link?: { href: Route; label: Copy };
  /**
   * Why some of its fields stand locked while the record is open, each reason once, which the lock line says; each
   * field it holds is `isLocked`, off the same fact.
   */
  locks?: readonly LockReason[];
  /** Why the record is closed, which opens it read-only rather than open to a save the write refuses. */
  closed?: Copy;
  /** A box under the head lines saying where to turn, the same on every page carrying it, whatever the record's state. */
  callout?: CalloutProps;
  editor: Editor<Values>;
  /** The page's own words on the bar's status line, before its count of unsaved changes. */
  barText?: Copy;
  sections: readonly [EditorPart, ...EditorPart[]];
  /** The danger box: its title, naming what its acts are about, and its rows. */
  danger?: { title: Copy; acts: ReadonlyArray<DangerAct>; outlivesClosed?: true };
}) {
  const form = useRef<HTMLFormElement>(null);
  // Keyed by each field's name, as the save's own keys stand under `changes`; one object while the rules stand.
  const boxRules = useMemo(() => byBox(rules), [rules]);
  // Each field judged as if it stood empty, so a filled one the draft needs keeps its mark while it is typed in.
  const required =
    requiredOf === undefined
      ? undefined
      : Object.keys(editor.draft).filter((box) => requiredOf({ ...editor.draft, [box]: null }).includes(box));
  // A closed record's one reason covers every field, so it stands alone.
  const lock = closed ?? (locks.length === 0 ? undefined : COPY.template.lockLine(locks));

  return (
    <RailPage
      scope="area"
      title={title}
      chip={chip}
      flag={flag}
      link={link}
      bar={
        closed === undefined ? (
          <EditorBar
            status={editor.status}
            text={barText}
            isPending={editor.isPending}
            question={{ asked: editor.question, confirm: editor.confirm, decline: editor.decline }}
            onSave={() => form.current?.requestSubmit()}
          />
        ) : undefined
      }>
      <HeldForm
        ref={form}
        fieldErrors={editor.fieldErrors}
        rules={boxRules}
        required={required}
        // The browser judges each field's own rules first; a field it keeps back points the status line at it.
        onBlock={() => editor.block()}
        // A second save mid-flight would go on the version the first stores past, its refusal standing over a save that
        // went through.
        isBusy={editor.isPending}
        onSend={() => editor.submit()}
        className={formColumn()}>
        {/* The lines under the title, the Vorschau and the lock, one step apart as a box's title and its line are. */}
        <div className={editorHead()}>
          {lead !== undefined && <p>{lead}</p>}
          <p className={lockSlot()}>{lock}</p>
        </div>
        {callout !== undefined && <Callout {...callout} />}
        <FormClosed value={closed !== undefined}>
          <DraftUnsaved value={editor.count > 0 ? COPY.template.draftUnsaved : undefined}>
            {/* An act that removes or swaps its own button leaves the focus on its section's first control, or on the
                editor's where it took the section's last control or the section itself. */}
            <ActScope>
              {sections.map((section) =>
                "block" in section ? (
                  <Fragment key={section.id}>{section.block}</Fragment>
                ) : (
                  <ActScope key={section.id}>
                    <Section title={section.title}>{section.fields}</Section>
                  </ActScope>
                ),
              )}
              {(closed === undefined || danger?.outlivesClosed === true) && danger !== undefined && danger.acts.length > 0 && (
                <ActScope>
                  <Section
                    title={danger.title}
                    danger={danger.acts.map((act) => (
                      <DangerRow
                        key={act.name}
                        act={act}
                      />
                    ))}
                  />
                </ActScope>
              )}
            </ActScope>
          </DraftUnsaved>
        </FormClosed>
      </HeldForm>
    </RailPage>
  );
}
