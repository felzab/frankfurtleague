"use client";

import { CheckboxButton, CheckboxField } from "react-aria-components/Checkbox";

import { textOf } from "@/core/copy";

import { MessageLine, RequiredMark, useFieldLock, useFieldWait } from "./FieldParts";
import { toggleBox, toggleField, toggleLine, toggleRow } from "./fieldStyles";
import { useBoxRule } from "./HeldForm";
import { Icon } from "./Icon";

import type { Copy, Words } from "@/core/copy";
import type { CheckboxFieldProps } from "react-aria-components/Checkbox";

/** Required where its lane's rule says so: a box only a tick meets, such as a declaration, never a yes or no. */
function BoxField(field: Omit<CheckboxFieldProps, "isReadOnly" | "isRequired">) {
  const lock = useFieldLock(false, useBoxRule(field.name).required);
  return (
    <CheckboxField
      inert={useFieldWait()}
      {...field}
      isReadOnly={lock.isReadOnly}
      isRequired={lock.isRequired}
    />
  );
}

/** The ring goes around the box alone, so the box is its button's direct child. */
function Box({ selected, invalid }: { selected: boolean; invalid: boolean }) {
  return (
    <span
      data-kit-focus="box"
      className={toggleBox({ shape: "square", selected, invalid })}>
      {selected && (
        <Icon
          glyph="check"
          size={12}
        />
      )}
    </span>
  );
}

/** A saved yes or no, such as a consent, or a declaration its form requires ticked. */
export function Checkbox({
  label,
  description,
  isDisabled = false,
  name,
  isSelected,
  defaultSelected,
  onChange,
  ...described
}: {
  label: Words;
  description?: Copy;
  /** A line outside the field describing it, such as a consent's, by its id; read with the description's own. */
  "aria-describedby"?: string;
  isDisabled?: boolean;
  name?: string;
  isSelected?: boolean;
  defaultSelected?: boolean;
  onChange?: (isSelected: boolean) => void;
}) {
  return (
    <BoxField
      className={toggleField()}
      aria-describedby={described["aria-describedby"]}
      name={name}
      isSelected={isSelected}
      defaultSelected={defaultSelected}
      onChange={onChange}
      isDisabled={isDisabled}>
      <CheckboxButton className={toggleRow({ in: "field" })}>
        {({ isSelected: selected, isInvalid: invalid, isRequired: required }) => (
          <>
            <Box
              selected={selected}
              invalid={invalid}
            />
            <span>
              {textOf(label)}
              <RequiredMark isRequired={required} />
            </span>
          </>
        )}
      </CheckboxButton>
      {/* Drawn with no description too, since a required box's error stands here, and hidden while empty. */}
      <div className={toggleLine()}>
        <MessageLine description={description} />
      </div>
    </BoxField>
  );
}
