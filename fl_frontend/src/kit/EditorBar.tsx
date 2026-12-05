"use client";

import { useState } from "react";

import { LINE_SEPARATOR } from "@/core/copy";
import { COPY } from "@/core/copy/shared";

import { Button } from "./Button";
import { ConfirmDialog } from "./ConfirmDialog";
import { StatusLine } from "./FieldParts";
import { statusLine } from "./fieldStyles";
import { editorBarLook } from "./railStyles";
import { tv } from "./tv";

import type { SaveQuestion } from "@/core/action";
import type { Copy } from "@/core/copy";
import type { FormStatus } from "./useFormAction";

/** The question the server held a save back for, and the person's two answers to it. */
type BarQuestion = { asked: SaveQuestion | null; confirm: () => void; decline: () => void };

const pageLine = tv({
  slots: {
    // One line and no more: a part that does not fit beside the one before it wraps under it, out of the line's sight.
    line: statusLine({ placement: "row", tone: "changes", class: "flex h-5 flex-wrap content-start overflow-hidden whitespace-nowrap" }),
    text: "max-w-full min-w-0 truncate",
    // Its separator goes with it, kept whole, since a flex item drops the space it opens with.
    count: "whitespace-pre",
  },
});

/**
 * The bar's line on a page stating something of its own there, the count of unsaved changes giving way whole where
 * both do not fit, and a save's outcome taking the whole line.
 */
function PageLine({ text, status }: { text: Copy; status: FormStatus }) {
  const look = pageLine();
  const isOutcome = status !== null && status.tone !== "changes";
  return (
    <>
      {!isOutcome && (
        <p className={look.line()}>
          <span className={look.text()}>{text}</span>
          {status !== null && (
            <span className={look.count()}>
              {LINE_SEPARATOR}
              {status.text}
            </span>
          )}
        </p>
      )}
      <StatusLine
        status={isOutcome ? status : null}
        placement="row"
      />
    </>
  );
}

/**
 * The editor's one save, a done save staying on its line rather than in a toast, since the bar is a fixed row that
 * moves nothing as it speaks.
 */
export function EditorBar({
  status,
  text,
  isPending,
  question,
  onSave,
}: {
  status: FormStatus;
  /** The page's own words on the status line, which a save's outcome takes the place of. */
  text?: Copy;
  isPending: boolean;
  question: BarQuestion;
  onSave: () => void;
}) {
  // The words of the last question asked, which the dialog keeps while it fades out.
  const [shown, setShown] = useState(question.asked);
  if (question.asked !== null && question.asked !== shown) setShown(question.asked);
  const held = {
    isOpen: question.asked !== null,
    onOpenChange: (isOpen: boolean) => {
      if (!isOpen) question.decline();
    },
  };
  const look = editorBarLook();
  return (
    // A landmark of its own, named by its act, at the foot of `main`: a screen reader moving between landmarks reaches
    // the save without passing through the page's content.
    <div
      role="region"
      aria-label={COPY.shared.verb.save}
      className={look.bar()}>
      <div className={look.row()}>
        {text === undefined ? (
          <StatusLine
            status={status}
            placement="row"
          />
        ) : (
          <PageLine
            text={text}
            status={status}
          />
        )}
        <Button
          variant="primary"
          label={COPY.shared.verb.save}
          isBusy={isPending}
          onPress={onSave}
        />
      </div>
      {/* Mounted closed from the first render, since a held dialog mounted open is closed again by its own cleanup. */}
      <ConfirmDialog
        question={
          shown === null
            ? null
            : {
                verb: "save",
                subject: shown.subject,
                consequence: shown.consequence,
                ...(shown.facts === undefined ? {} : { facts: shown.facts }),
                tone: "primary",
              }
        }
        open={held}
        onConfirm={question.confirm}
      />
    </div>
  );
}
