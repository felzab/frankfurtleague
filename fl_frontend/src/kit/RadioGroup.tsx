"use client";

import { RadioGroup as AriaRadioGroup, RadioButton, RadioField } from "react-aria-components/RadioGroup";
import { Text } from "react-aria-components/Text";

import { textOf } from "@/core/copy";

import { FieldLabel, MessageLine, useFieldLock, useFieldWait } from "./FieldParts";
import {
  choiceCard,
  choiceField,
  fieldRoot,
  messageLine,
  radioDot,
  radioList,
  toggleBox,
  toggleField,
  toggleLine,
  toggleRow,
} from "./fieldStyles";
import { useBoxRule } from "./HeldForm";

import type { Copy, Words } from "@/core/copy";
import type { Choice } from "./FieldParts";

/**
 * An answer of the list: the catalogue's words, or a wording of its own such as a consent's option, which stands as
 * it was shown; one the person may not pick stays in the list, closed, its `description` saying why.
 */
type ListChoice = { id: string; label: Words; description?: Copy; isDisabled?: boolean };

/**
 * An answer that needs describing: its title and the one line under it, or its title alone where the title says the
 * whole answer, as the same-person question's two do.
 */
type DescribedChoice = Choice & { line?: Copy };

/** The circle drawn for an answer, the focus ring's target, so it stays its answer's button's direct child. */
function Circle({ isSelected, invalid }: { isSelected: boolean; invalid: boolean }) {
  return (
    <span
      data-kit-focus="box"
      className={toggleBox({ shape: "round", selected: isSelected, invalid })}>
      {isSelected && <span className={radioDot()} />}
    </span>
  );
}

/** One required choice of two to four, drawn as selectable cards where each answer needs describing. */
export function RadioGroup({
  label,
  name,
  value,
  defaultValue,
  onChange,
  "aria-describedby": describedBy,
  ...answers
}: {
  label: Words;
  /** A line outside the group describing it, such as a consent's, by its id. */
  "aria-describedby"?: string;
  name?: string;
  /** The answer its form holds, `null` while none is chosen; left out where the group holds its own. */
  value?: string | null;
  defaultValue?: string | null;
  onChange?: (value: string) => void;
} & ({ layout?: "list"; choices: readonly ListChoice[] } | { layout: "cards"; choices: readonly DescribedChoice[] })) {
  const lock = useFieldLock(false, useBoxRule(name).required);
  return (
    <AriaRadioGroup
      inert={useFieldWait()}
      className={fieldRoot()}
      aria-describedby={describedBy}
      name={name}
      value={value}
      defaultValue={defaultValue}
      onChange={onChange}
      isRequired={lock.isRequired}
      isReadOnly={lock.isReadOnly}>
      <FieldLabel
        label={label}
        isRequired={lock.isRequired}
      />
      <div className={radioList()}>
        {answers.layout === "cards"
          ? answers.choices.map((choice) => {
              const card = choiceCard();
              return (
                <RadioField
                  key={choice.id}
                  value={choice.id}
                  className={choiceField()}>
                  <RadioButton className={card.card()}>
                    {({ isSelected, isInvalid }) => (
                      <>
                        <Circle
                          isSelected={isSelected}
                          invalid={isInvalid}
                        />
                        <span className={card.words()}>
                          <span className={card.title()}>{textOf(choice.label)}</span>
                          {/* None without a line: an empty one would still take the grid's gap under the title. */}
                          {choice.line !== undefined && <span className={card.line()}>{choice.line}</span>}
                        </span>
                      </>
                    )}
                  </RadioButton>
                </RadioField>
              );
            })
          : answers.choices.map(({ id, label: answer, description, isDisabled }) => (
              <RadioField
                key={id}
                value={id}
                isDisabled={isDisabled}
                className={description === undefined ? choiceField() : toggleField()}>
                {/* A described answer takes its field's two columns, so the line under it starts where its label does. */}
                <RadioButton className={toggleRow({ in: description === undefined ? "list" : "field" })}>
                  {({ isSelected, isInvalid }) => (
                    <>
                      <Circle
                        isSelected={isSelected}
                        invalid={isInvalid}
                      />
                      {textOf(answer)}
                    </>
                  )}
                </RadioButton>
                {description !== undefined && (
                  <div className={toggleLine()}>
                    <Text
                      slot="description"
                      className={messageLine({ tone: "description" })}>
                      {description}
                    </Text>
                  </div>
                )}
              </RadioField>
            ))}
      </div>
      <MessageLine />
    </AriaRadioGroup>
  );
}
