"use client";

import { CheckboxButton, CheckboxField } from "react-aria-components/Checkbox";
import { CheckboxGroup } from "react-aria-components/CheckboxGroup";
import { RadioButton, RadioField, RadioGroup } from "react-aria-components/RadioGroup";

import { textOf } from "@/core/copy";

import { CutText } from "./CutText";
import { FieldLabel, MessageLine, useFieldLock, useFieldWait } from "./FieldParts";
import { choiceButton, choiceField, choiceGroup, fieldRoot } from "./fieldStyles";
import { useBoxRule } from "./HeldForm";

import type { Words } from "@/core/copy";
import type { ReactNode } from "react";
import type { Choice } from "./FieldParts";

type Shared = {
  label: Words;
  choices: readonly Choice[];
  /**
   * The box the group posts under, by which the form's served refusal stands on it (`HeldForm`) as on any field: its
   * line shows it, its frame's edge marks it, and the form's report focuses it. Required, so no choice leaves the
   * server's fault standing nowhere.
   */
  name: string;
};

/**
 * An answer whose word a small mark stands before, such as a card's colour before „Gelb“: the mark shows what the word
 * says, so it is drawn for the eye alone and the word stays the answer's name.
 */
type MarkedChoice = Choice & { mark?: ReactNode };

/**
 * One short single choice of two to four answers, such as a goal's side, its label naming the group to a screen reader
 * alone (`labelHidden`) where the place around it names it on the screen. React Aria's `RadioGroup`, the segments its
 * radios, so the group is heard as required and as invalid, the browser's own check refuses it left empty at the send,
 * and an arrow key moves the answer as a radio group's does. `null` chooses none while the answer is not yet given, as
 * a new goal's side. Its segments stand on one line, never wrapping out of their frame: a column holding it gives it
 * the frame's whole width.
 */
export function Segmented<Id extends string>({
  label,
  labelHidden = false,
  name,
  choices,
  value,
  onChange,
}: Omit<Shared, "choices"> & {
  choices: readonly (MarkedChoice & { id: Id })[];
  value?: Id | null;
  onChange?: (id: Id) => void;
  labelHidden?: boolean;
}) {
  const lock = useFieldLock(false, useBoxRule(name).required);
  return (
    <RadioGroup
      // React Aria's group keeps the name of its first render, so a row's group whose place moves is drawn anew.
      key={name}
      inert={useFieldWait()}
      className={fieldRoot()}
      aria-label={labelHidden ? textOf(label) : undefined}
      orientation="horizontal"
      name={name}
      value={value}
      // Every radio's value is a choice's id, so the string React Aria hands back is one.
      onChange={onChange && ((id) => onChange(id as Id))}
      isRequired={lock.isRequired}
      isReadOnly={lock.isReadOnly}>
      {!labelHidden && (
        <FieldLabel
          label={label}
          isRequired={lock.isRequired}
        />
      )}
      <div className={choiceGroup({ kind: "segmented" })}>
        {choices.map((choice) => (
          <RadioField
            key={choice.id}
            value={choice.id}
            aria-label={choice.spoken === undefined ? undefined : textOf(choice.spoken)}
            className={choiceField()}>
            <RadioButton
              data-kit-focus="ring"
              className={choiceButton({ kind: "segmented" })}>
              <span className="inline-flex min-w-0 items-center gap-1.5">
                {choice.mark}
                <CutText
                  text={textOf(choice.label)}
                  className="min-w-0 truncate"
                />
              </span>
            </RadioButton>
          </RadioField>
        ))}
      </div>
      <MessageLine />
    </RadioGroup>
  );
}

/**
 * A small multi-select of short words, such as a season's allowed Stufen, one box per answer. React Aria's
 * `CheckboxGroup`, the boxes its checkboxes, so the
 * group is heard as required and as invalid, and the browser's own check refuses it left with none chosen at the send.
 */
export function ToggleBoxes({
  label,
  name,
  choices,
  value,
  onChange,
}: Shared & {
  value?: readonly string[];
  onChange?: (ids: string[]) => void;
}) {
  const lock = useFieldLock(false, useBoxRule(name).required);
  return (
    <CheckboxGroup
      inert={useFieldWait()}
      className={fieldRoot()}
      name={name}
      value={value === undefined ? undefined : [...value]}
      onChange={onChange}
      isRequired={lock.isRequired}
      isReadOnly={lock.isReadOnly}>
      <FieldLabel
        label={label}
        isRequired={lock.isRequired}
      />
      <div className={choiceGroup({ kind: "boxes" })}>
        {choices.map((choice) => (
          <CheckboxField
            key={choice.id}
            value={choice.id}
            className={choiceField()}>
            <CheckboxButton
              data-kit-focus="ring"
              className={choiceButton({ kind: "boxes" })}>
              {textOf(choice.label)}
            </CheckboxButton>
          </CheckboxField>
        ))}
      </div>
      <MessageLine />
    </CheckboxGroup>
  );
}
