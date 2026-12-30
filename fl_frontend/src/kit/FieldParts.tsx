"use client";

import { useContext } from "react";

import { FieldError, FieldErrorContext } from "react-aria-components/FieldError";
import { Label } from "react-aria-components/Label";
import { Text } from "react-aria-components/Text";
import { useIsSSR } from "react-aria/SSRProvider";

import { textOf } from "@/core/copy";
import { COPY } from "@/core/copy/shared";

import { fieldLabel, lockMark, messageLine, requiredMark, statusLine } from "./fieldStyles";
import { FormClosed } from "./formClosed";
import { Icon } from "./Icon";

import type { Copy, Words } from "@/core/copy";
import type { CalendarDay } from "@/core/format";
import type { ValidationResult } from "react-aria-components/FieldError";
import type { FormStatus } from "./useFormAction";

/** One answer of a fixed choice, `spoken` its name to a screen reader where `label` draws a short form. */
export type Choice = { id: string; label: Words; spoken?: Words };

/** What a field's message needs to name the rule its value broke. */
export type Constraints = {
  maxLength?: number;
  minLength?: number;
  /** The example a malformed value is shown, as in „Format: name@example.com“. */
  example?: Copy;
  /** A date's bounds, which an earlier or a later day is shown. */
  earliest?: CalendarDay;
  latest?: CalendarDay;
};

/**
 * The browser's validity flags as the fixed field messages, so no browser wording and no schema reaches
 * the client. A message the server or the form sent stands as it came: React Aria marks every message it did not
 * read off the browser's own check, a form's `validationErrors` and a `validate` function's alike, `customError`
 * (`useFormValidationState`). A native flag no constraint words carries the browser's or React Aria's own
 * wording, which no catalogue holds, so it answers the shared failure line.
 */
function fieldMessage({ validationDetails, validationErrors }: ValidationResult, constraints: Constraints) {
  const { field } = COPY.shared;
  if (validationDetails.valueMissing) return field.required;
  if (validationDetails.tooLong && constraints.maxLength !== undefined) return field.maxChars(constraints.maxLength);
  if (validationDetails.tooShort && constraints.minLength !== undefined) return field.minChars(constraints.minLength);
  if (validationDetails.rangeUnderflow && constraints.earliest !== undefined) return field.earliest(constraints.earliest);
  if (validationDetails.rangeOverflow && constraints.latest !== undefined) return field.latest(constraints.latest);
  // No kit field sets the `pattern` attribute, so no `patternMismatch` arises: a pattern is the field's `validate`.
  if ((validationDetails.typeMismatch || validationDetails.badInput) && constraints.example !== undefined) {
    return field.format(constraints.example);
  }
  return validationDetails.customError ? validationErrors[0] : COPY.shared.failure.unnamed;
}

/**
 * Never in a closed form or on a locked field, and handed to React Aria in place of the field's own prop, since React
 * Aria sets `required` from `isRequired` whatever `isReadOnly` says.
 */
function asksForValue(isRequired: boolean, isClosed: boolean, isLocked: boolean): boolean {
  return isRequired && !isClosed && !isLocked;
}

/** Hidden from assistive technology, which hears the field's required state instead, and kept on the label's last line. */
export function RequiredMark({ isRequired }: { isRequired: boolean }) {
  return (
    asksForValue(isRequired, useContext(FormClosed), false) && (
      <span
        aria-hidden
        className={requiredMark()}>
        {"\u00A0*"}
      </span>
    )
  );
}

/**
 * A lock makes a field read-only rather than disabled, which the keys would pass over, and a closed form marks no
 * field, since its one reason covers them all.
 */
export function useFieldLock(isLocked: boolean, isRequired = false): { isReadOnly: boolean; isMarked: boolean; isRequired: boolean } {
  const isClosed = useContext(FormClosed);
  return {
    isReadOnly: isClosed || isLocked,
    isMarked: isLocked && !isClosed,
    isRequired: asksForValue(isRequired, isClosed, isLocked),
  };
}

/**
 * The `inert` of every field a person types into or toggles until the page hydrates, since React writes over what was
 * typed before, and `disabled` would drop the field from what its form posts.
 */
export function useFieldWait(): boolean {
  return useIsSSR();
}

/** The lock mark after a locked control's label, a field's or a switch's alike. */
export function LockMark() {
  return (
    <span className={lockMark()}>
      <Icon
        glyph="locked"
        size={12}
      />
    </span>
  );
}

/**
 * The label above a field, a locked one taking the lock mark in the asterisk's place, since a value nobody can change
 * asks nothing of the reader.
 */
export function FieldLabel({ label, isRequired, isLocked = false }: { label: Words; isRequired: boolean; isLocked?: boolean }) {
  return (
    <Label className={fieldLabel()}>
      {textOf(label)}
      {isLocked ? <LockMark /> : <RequiredMark isRequired={isRequired} />}
    </Label>
  );
}

/**
 * A form's status line, its outcome in a status region there from the first render, since one drawn with its first
 * words is not reliably heard, and the count of unsaved fields outside it, as it changes on every keystroke.
 */
export function StatusLine({ status, placement }: { status: FormStatus; placement: "row" | "column" }) {
  const outcome = status?.tone === "changes" ? null : status;
  return (
    <>
      {status?.tone === "changes" && <p className={statusLine({ placement, tone: "changes" })}>{status.text}</p>}
      <p
        role="status"
        className={statusLine({ placement, tone: outcome?.tone, class: "empty:sr-only" })}>
        {outcome?.text}
      </p>
    </>
  );
}

/**
 * The line under a field: its error once the value is committed or the form sent, else a change's consequence, which a
 * closed form never draws, else the description.
 */
export function MessageLine({
  description,
  consequence,
  constraints = {},
}: {
  description?: Copy;
  consequence?: Copy;
  constraints?: Constraints;
}) {
  const validation = useContext(FieldErrorContext);
  const shown = useContext(FormClosed) ? undefined : consequence;

  if (validation?.isInvalid) {
    return (
      <FieldError
        data-kit-message
        className={messageLine({ tone: "danger" })}>
        {(result) => fieldMessage(result, constraints)}
      </FieldError>
    );
  }
  const words = shown ?? description;
  return (
    words !== undefined && (
      <Text
        slot="description"
        data-kit-message
        className={messageLine({ tone: shown === undefined ? "description" : "consequence" })}>
        {words}
      </Text>
    )
  );
}
