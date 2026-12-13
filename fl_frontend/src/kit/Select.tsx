"use client";

import { Select as AriaSelect, Button, SelectValue } from "react-aria-components/Select";

import { textOf } from "@/core/copy";

import { FieldLabel, MessageLine, useFieldLock } from "./FieldParts";
import { fieldFrame, fieldRoot } from "./fieldStyles";
import { useBoxRule } from "./HeldForm";
import { Icon } from "./Icon";
import { OptionList } from "./OptionList";
import { ChosenField } from "./TextField";

import type { Copy, Words } from "@/core/copy";
import type { Option } from "./OptionList";

/** Pick one of five or more choices, or an optional one where „Keines“ is a real answer. */
export function Select({
  label,
  labelHidden = false,
  holds,
  description,
  consequence,
  options,
  isLocked = false,
  name,
  value,
  defaultValue,
  onChange,
  act,
}: {
  label: Words;
  /** Whether the label names the field to a screen reader alone, the title of a section holding this one field. */
  labelHidden?: boolean;
  /** The characters the longest choice holds, where every choice is a count. */
  holds?: 2;
  description?: Copy;
  consequence?: Copy;
  options: readonly Option[];
  /** Held fixed by its record: read-only, its label marked with the lock. */
  isLocked?: boolean;
  name?: string;
  value?: string | null;
  defaultValue?: string | null;
  onChange?: (id: string | null) => void;
  /**
   * An entry under a rule that acts rather than chooses, such as taking over the last line-up, for a select whose
   * `value` its caller holds, which the act leaves as it was.
   */
  act?: { label: Copy; onAction: () => void };
}) {
  const lock = useFieldLock(isLocked, useBoxRule(name).required);
  const frame = {
    width: holds === undefined ? "standard" : "short",
    holds,
    figures: holds !== undefined,
    inset: "start",
    layout: "trigger",
  } as const;
  if (lock.isReadOnly) {
    const chosen = options.find((option) => option.id === (value === undefined ? defaultValue : value));
    return (
      <ChosenField
        label={label}
        labelHidden={labelHidden}
        words={chosen === undefined ? "" : textOf(chosen.label)}
        isRequired={lock.isRequired}
        isMarked={lock.isMarked}
        frame={fieldFrame(frame)}
        description={description}
        consequence={consequence}
      />
    );
  }
  return (
    <AriaSelect
      className={fieldRoot()}
      aria-label={labelHidden ? textOf(label) : undefined}
      name={name}
      value={value}
      defaultValue={defaultValue}
      // Every option's id is a string, so the key handed back is one. React Aria's select hands a press on the act's entry
      // to its selection whenever a value stands, an entry's own action only while none does, so a key no option holds is
      // the act's.
      onChange={(key) => {
        if (key !== null && !options.some((option) => option.id === key)) act?.onAction();
        else onChange?.(key === null ? null : String(key));
      }}
      isRequired={lock.isRequired}
      // Nothing while none is chosen, as an empty text field shows nothing: no field has a placeholder,
      // and React Aria's own, „Element wählen“, is words outside the catalogue.
      placeholder="">
      {!labelHidden && (
        <FieldLabel
          label={label}
          isRequired={lock.isRequired}
          isLocked={lock.isMarked}
        />
      )}
      <Button
        data-kit-focus="field"
        className={fieldFrame(frame)}>
        <SelectValue className="truncate" />
        <Icon
          glyph="expand"
          size={16}
        />
      </Button>
      <MessageLine
        description={description}
        consequence={consequence}
      />
      <OptionList
        options={options}
        // A select filters nothing by typing, so the entry holds no typed text.
        act={act && { ...act, typed: "" }}
      />
    </AriaSelect>
  );
}
