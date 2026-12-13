"use client";

import { useId } from "react";

import { Group } from "react-aria-components/Group";
import { TextField as AriaTextField, Input, TextArea } from "react-aria-components/TextField";

import { textOf } from "@/core/copy";
import { COPY } from "@/core/copy/shared";
import { isDeliverableAddress, KONTAKT_EMAIL_MAX_LENGTH } from "@/core/emailAddress";

import { FieldLabel, MessageLine, useFieldLock, useFieldWait } from "./FieldParts";
import { fieldFrame, fieldRoot, fieldSignifier, fieldUnit, groupInput } from "./fieldStyles";
import { useBoxRule } from "./HeldForm";
import { Icon } from "./Icon";

import type { BoxRule } from "@/core/boxRules";
import type { Copy, Words } from "@/core/copy";
import type { Ref } from "react";
import type { Constraints } from "./FieldParts";

type Shared = {
  label: Words;
  /**
   * Held fixed by its record, such as a season's points once it has begun: read-only, its label marked with the lock,
   * while the editor's lock line says why.
   */
  isLocked?: boolean;
  /** The box the field posts under, by which its form hands it the rules its lane holds it to. */
  name?: string;
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  /** Whether the label names the field to a screen reader alone, where a section's title or a column head names it. */
  labelHidden?: boolean;
  /** The line under the field when nothing is wrong: what to type, where the label alone does not say it. */
  description?: Copy;
  /** What changing this value sets off beyond the record. */
  consequence?: Copy;
};

/**
 * What a text or digits field asks of the person about themselves, as the HTML autofill token the browser
 * fills from what it holds: only where the field asks for the person's own name, school or address.
 */
type Autofill = "name" | "given-name" | "family-name" | "organization" | "street-address" | "postal-code" | "address-level2";

/**
 * Only where the person types their own address, `username` where it signs in: an address typed for somebody else
 * would stay in the browser and be offered to the next form.
 */
type EmailAutofill = "email" | "username";

type Kind =
  | { kind: "text"; autofill?: Autofill }
  | { kind: "digits"; autofill?: Autofill }
  | { kind: "email"; autofill?: EmailAutofill }
  /** `tel` only where the person types their own number, as an address. */
  | { kind: "tel"; autofill?: "tel" }
  | { kind: "url"; autofill?: never }
  /** A played minute, stoppage time after a plus, „90+3“. */
  | { kind: "minute"; autofill?: never };

// A field's width follows from what it holds, so no caller sets one.

/**
 * A value of a known length, `holds` counting its characters: 2 for a score or a count, 5 for a shirt number, a
 * minute, a price, a postcode or a house number.
 */
type Short = { holds: 2 | 5; unit?: Copy } & Kind & InputRef;

/** A value whose length varies, a name, an address, a phone number or a URL: the one standard width. */
type Standard = { holds?: never; unit?: never } & Kind & InputRef;

/** A one-line field's input, which a page focuses where its own press disabled the control holding the focus. */
type InputRef = { ref?: Ref<HTMLInputElement> };

/** A paragraph: its box's whole width at four lines. */
type Paragraph = { kind: "paragraph"; holds?: never; autofill?: never; unit?: never; ref?: never };

type TextFieldProps = Shared & (Short | Standard | Paragraph);

/**
 * A website takes `off`, and an address or a phone number too unless the caller says the field asks the person's own,
 * since most the site asks for are somebody else's, though a browser's address profile may still pass over the hint
 * and offer the person's own number.
 */
const KINDS = {
  text: { type: "text", inputMode: undefined, autoComplete: undefined },
  paragraph: { type: "text", inputMode: undefined, autoComplete: undefined },
  // A plain field opening the digits keyboard, with no stepper.
  digits: { type: "text", inputMode: "numeric", autoComplete: undefined },
  // The phone pad, which carries the plus beside the digits where `numeric`'s pad carries none; a plain text field
  // under it, so a keyboard whose pad lacks the plus still types one. The pattern is the caller's.
  minute: { type: "text", inputMode: "tel", autoComplete: undefined },
  email: { type: "email", inputMode: undefined, autoComplete: "off" },
  tel: { type: "tel", inputMode: undefined, autoComplete: "off" },
  url: { type: "url", inputMode: undefined, autoComplete: "off" },
} as const;

/** A digits field's own: digits alone, so anything else reads „Format: …“ at the send rather than reaching the server. */
const DIGITS = /^[0-9]*$/u;

/** The line a figure outside its lane's bounds reads, naming every bound, as the server's parse names them. */
function boundsLine({ min, max }: BoxRule): Copy | undefined {
  if (min !== undefined && max !== undefined) return COPY.shared.field.between(min, max);
  if (min !== undefined) return COPY.shared.field.min(min);
  return max === undefined ? undefined : COPY.shared.field.max(max);
}

/**
 * What the browser's own check passes and the server refuses, judged on the press so a slip costs no round trip, in the
 * phrase the server's refusal puts on the box.
 */
export function judgeOf(kind: TextFieldProps["kind"], isRequired: boolean, rule: BoxRule) {
  const { example } = rule;
  // Not the `pattern` attribute, which HTML compiles under `v`, where the contract's phone pattern is a SyntaxError a
  // browser drops in silence, and anchors whole, where JSON Schema matches anywhere; the name's `\p{L}` needs `u`.
  const patterns = example === undefined ? [] : (rule.patterns ?? []).map((source) => new RegExp(source, "u"));
  const bounds = boundsLine(rule);
  return (value: string): Copy | null => {
    // Trimmed, as the action strips what it sends.
    const trimmed = value.trim();
    if (trimmed === "") return isRequired && value !== "" ? COPY.shared.field.required : null;
    // Past the ceiling the browser's `maxLength`, or the server's, names the length rather than the shape.
    if (kind === "email" && trimmed.length <= KONTAKT_EMAIL_MAX_LENGTH && !isDeliverableAddress(trimmed)) {
      return COPY.shared.field.format(COPY.shared.field.exampleAddress);
    }
    const isShaped =
      (kind !== "digits" || DIGITS.test(trimmed)) && (patterns.length === 0 || patterns.some((pattern) => pattern.test(trimmed)));
    if (!isShaped && example !== undefined) return COPY.shared.field.format(example);
    if (bounds === undefined || kind !== "digits") return null;
    const figure = Number(trimmed);
    return (rule.min !== undefined && figure < rule.min) || (rule.max !== undefined && figure > rule.max) ? bounds : null;
  };
}

/**
 * Type text or a number: the label above, an asterisk after it on a required field, the field at the width of
 * what it holds, then its message line where it has something to say. An error first shows once the value is
 * committed or the form submitted, never while typing.
 */
export function TextField({ ref, ...props }: TextFieldProps) {
  const { label, labelHidden = false, description, consequence, isLocked = false, kind } = props;
  const rule = useBoxRule(props.name);
  const { maxLength, minLength } = rule;
  const keys = KINDS[kind];
  const width = kind === "paragraph" ? "full" : props.holds === undefined ? "standard" : "short";
  const constraints: Constraints = {
    maxLength,
    minLength,
    // The two kinds whose `type` the browser judges itself, a judgement no lane's rule states; a pattern words its own.
    example: kind === "url" ? COPY.shared.field.exampleUrl : kind === "email" ? COPY.shared.field.exampleAddress : undefined,
  };
  const frame = fieldFrame({ width, holds: props.holds, inset: "full", figures: kind === "digits" || kind === "minute" });
  const field =
    width === "full" ? (
      <TextArea
        data-kit-focus="field"
        rows={4}
        className={frame}
      />
    ) : (
      <Input
        ref={ref}
        data-kit-focus="field"
        // Names a short field to a pair around it, which leaves it its width.
        data-kit-short={width === "short" || undefined}
        className={frame}
      />
    );
  const unit = fieldUnit({ holds: props.holds });
  const unitId = useId();
  const lock = useFieldLock(isLocked, rule.required);

  return (
    <AriaTextField
      inert={useFieldWait()}
      className={fieldRoot()}
      aria-label={labelHidden ? textOf(label) : undefined}
      name={props.name}
      value={props.value}
      defaultValue={props.defaultValue}
      onChange={props.onChange}
      isRequired={lock.isRequired}
      validate={judgeOf(kind, lock.isRequired, rule)}
      isReadOnly={lock.isReadOnly}
      maxLength={maxLength}
      minLength={minLength}
      type={keys.type}
      inputMode={keys.inputMode}
      autoComplete={props.autofill ?? keys.autoComplete}
      aria-describedby={props.unit === undefined ? undefined : unitId}>
      {!labelHidden && (
        <FieldLabel
          label={label}
          isRequired={lock.isRequired}
          isLocked={lock.isMarked}
        />
      )}
      {props.unit === undefined ? (
        field
      ) : (
        // React Aria's group is the frame, so it rings and hovers as a whole; presentational, since the figure and its
        // unit are one control.
        <Group
          role="presentation"
          data-kit-focus="field"
          data-kit-short
          className={fieldFrame({ width: "short", inset: "full", class: unit.frame() })}>
          <Input
            ref={ref}
            data-kit-focus
            className={unit.value()}
          />
          {/* Read once, as the input's description, and hidden where it stands, so browsing past the field does
              not read it a second time: the label names what the figure counts, the unit what it counts in. */}
          <span
            id={unitId}
            aria-hidden
            className={unit.unit()}>
            {props.unit}
          </span>
        </Group>
      )}
      <MessageLine
        description={description}
        consequence={consequence}
        constraints={constraints}
      />
    </AriaTextField>
  );
}

/**
 * A select its record holds fixed or its form closed, drawn as a read-only text field, since React Aria's select takes
 * no read-only state and its closed trigger changes the value by the arrow keys and by typing.
 */
export function ChosenField({
  label,
  labelHidden,
  words,
  isRequired,
  isMarked,
  frame,
  description,
  consequence,
}: {
  label: Words;
  labelHidden: boolean;
  /** The chosen answer's words, or nothing where none is chosen, as the select shows them. */
  words: string;
  /** The select's own answer, which a lock or a closed form never asks. */
  isRequired: boolean;
  isMarked: boolean;
  /** The select trigger's frame, so the field stands at the trigger's size. */
  frame: string;
  description: Copy | undefined;
  consequence: Copy | undefined;
}) {
  return (
    <AriaTextField
      className={fieldRoot()}
      aria-label={labelHidden ? textOf(label) : undefined}
      value={words}
      isReadOnly>
      {!labelHidden && (
        <FieldLabel
          label={label}
          isRequired={isRequired}
          isLocked={isMarked}
        />
      )}
      {/* React Aria's group, so the frame carries `data-focus-visible`, the one mark a read-only field rings by, while
          the keys hold its input; presentational, since the answer and its arrow are one control. */}
      <Group
        role="presentation"
        data-kit-focus="field"
        className={frame}>
        <Input
          data-kit-focus
          className={groupInput({ class: "truncate" })}
        />
        <span className={fieldSignifier({ class: "flex" })}>
          <Icon
            glyph="expand"
            size={16}
          />
        </span>
      </Group>
      <MessageLine
        description={description}
        consequence={consequence}
      />
    </AriaTextField>
  );
}
