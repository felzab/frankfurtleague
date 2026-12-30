"use client";

import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";

import { Form } from "react-aria-components/Form";
import { useObjectRef } from "react-aria/useObjectRef";
import { flushSync } from "react-dom";

import type { BoxRule, BoxRules } from "@/core/boxRules";
import type { Copy } from "@/core/copy";
import type { ComponentProps, SyntheticEvent } from "react";

/** React Aria's `Form` types no `onChange`, capture handler or `noValidate`, and hands the DOM what it is spread. */
const FORM_ATTRIBUTES = {
  // The browser's own check would stop a press before hydration in silence on a control it cannot show, so `onSubmit` asks for it.
  noValidate: true,
  // React resets a form after a replayed press, so the reset is refused ahead of React Aria's listener, which heeds it.
  onResetCapture: (event: SyntheticEvent<HTMLFormElement>) => event.preventDefault(),
};

/** The server's faults by the box each stands on, its `name`. */
export type FieldFaults = Readonly<Record<string, Copy>>;

const Faults = createContext<FieldFaults | undefined>(undefined);

/**
 * The server's faults standing on the form, for a part holding no box of its own, such as a list's refusal under its
 * rows; they are the faults React Aria holds, so they stand and go with them.
 */
export function useFieldFaults(): FieldFaults | undefined {
  return useContext(Faults);
}

/** What the form holds each box to: its lane's rules, and the boxes the form's own draft needs filled beside them. */
type Held = { readonly rules: BoxRules; readonly required: ReadonlySet<string> };

const Rules = createContext<Held>({ rules: {}, required: new Set() });

/** A row's index in a box's name, as `scorers.2.minute` holds one, which its lane's rules key as every row's `*`. */
const ROW = /(?<=^|\.)\d+(?=\.|$)/gu;

/**
 * The rule the browser's pass holds a box to by the `name` it posts under, a list's row by the rule every row takes,
 * required where the form's own draft needs it filled too.
 */
export function useBoxRule(name: string | undefined): BoxRule {
  const { rules, required } = useContext(Rules);
  if (name === undefined) return {};
  const rule = rules[name] ?? rules[name.replace(ROW, "*")] ?? {};
  return required.has(name) ? { ...rule, required: true } : rule;
}

type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

const isControl = (element: Element): element is Control =>
  element instanceof HTMLInputElement || element instanceof HTMLSelectElement || element instanceof HTMLTextAreaElement;

/**
 * The controls judging a box the answer names: the box itself, or, where it is a hidden input no browser judges, as a
 * record picker's id, the judged controls of the field around it.
 */
const judgedFor = (faults: FieldFaults, control: Element): readonly Control[] => {
  if (!isControl(control) || !Object.hasOwn(faults, control.name)) return [];
  if (control.willValidate) return [control];
  return [...(control.parentElement?.querySelectorAll("input, select, textarea") ?? [])].filter(
    (judged): judged is Control => isControl(judged) && judged.willValidate,
  );
};

/**
 * To the middle, since Safari's own scroll leaves the box or its label under the frame's bar; not in a dialog, where the
 * call would move the page behind as well.
 */
const scrollToFaultedBox = (form: HTMLFormElement): void => {
  if (form.closest('[role="dialog"]') === null) form.querySelector(":focus")?.scrollIntoView({ block: "center" });
};

/**
 * The one judged form of the site, a dialog's included: the browser judges every box on the press, and each fault the
 * server answers stands on its box until that box changes or the next press.
 */
export function HeldForm({
  ref,
  isBusy,
  onSend,
  fieldErrors,
  rules,
  required,
  carry = {},
  onBlock,
  onEdit,
  children,
  ...form
}: Omit<ComponentProps<typeof Form>, "action" | "onSubmit" | "validationErrors" | "validationBehavior" | "onInvalid"> & {
  /** The send is on its way or the act is closed, so a press sends nothing; required, so no form forgets it. */
  isBusy: boolean;
  onSend: (formData: FormData) => void;
  /** The last answer's faults, which a press ends; required, so no form leaves the server's faults off its boxes. */
  fieldErrors: FieldFaults | undefined;
  /** Each box's rules from its lane's input, by the name it posts under; required, so no form judges by rules of its own. */
  rules: BoxRules;
  /** The boxes the form's own draft needs filled beside its lane's rules, such as an editor's, by their names. */
  required?: readonly string[];
  /** What the form posts unseen beside its boxes: a link's token, the record it is about, the account a touch answers for. */
  carry?: Readonly<Record<string, string>>;
  /** The browser's pass held the press back, which a status line points at the boxes for. */
  onBlock?: () => void;
  /** An input of the form changed, at each keystroke. */
  onEdit?: () => void;
}) {
  const element = useObjectRef(ref);
  const attributes = { ...FORM_ATTRIBUTES, onChange: onEdit };
  // One object while the rules and the needed boxes stand, so a form's own render renders no field again for them.
  const needed = required?.join(" ") ?? "";
  const held = useMemo<Held>(() => ({ rules, required: new Set(needed.split(" ").filter(Boolean)) }), [rules, needed]);
  // The answer a press has ended, whose faults stand on no box whatever the form's holder still hands down.
  const [ended, setEnded] = useState<FieldFaults>();
  const standing = fieldErrors === ended ? undefined : fieldErrors;
  const isHeld = useRef(false);
  const isReporting = useRef(false);
  // A ref outlives an `Activity`, which re-creates the effect below each time Next shows the page again, so an answer
  // already reported never takes the focus again.
  const reported = useRef<FieldFaults | undefined>(undefined);
  // A parent's passive effect runs once every field has set its fault as its validity and attached the `invalid`
  // listener by which React Aria focuses the first invalid box.
  useEffect(() => {
    const form = element.current;
    if (form === null || fieldErrors === undefined || fieldErrors === reported.current) return;
    reported.current = fieldErrors;
    isReporting.current = true;
    const focused = document.activeElement;
    try {
      // The named boxes alone, since React Aria commits the fault of every box an `invalid` event reaches.
      for (const control of [...form.elements].flatMap((named) => judgedFor(fieldErrors, named))) control.checkValidity();
    } finally {
      isReporting.current = false;
    }
    // Where the report left the focus alone, the person may be at another box, which the page stays with.
    if (document.activeElement !== focused) scrollToFaultedBox(form);
  }, [fieldErrors, element]);
  return (
    <Form
      {...form}
      {...attributes}
      ref={element}
      validationErrors={standing}
      onInvalid={(event) => {
        // It bubbles through a portal as the submit below does.
        event.stopPropagation();
        // A report stands for no press, so it tells `onBlock` nothing.
        if (!isReporting.current) onBlock?.();
      }}
      // A press before hydration would be the browser's own GET with every field in the URL; React keeps it and replays
      // every press in one task once hydrated, where only the first presses again, onto the current `onSubmit`.
      action={() => {
        if (isHeld.current) return;
        isHeld.current = true;
        element.current?.requestSubmit();
      }}
      onSubmit={(event) => {
        // React's submit bubbles through a portal, so a dialog's press would otherwise submit the form around it too.
        event.preventDefault();
        event.stopPropagation();
        // Enter in a lone field submits past a busy button, and a second send mid-flight would act twice.
        if (isBusy) return;
        const pressed = event.currentTarget;
        // A served fault stands as the browser's own rule on its box until that box changes, so the press ends it in a
        // render the check below waits for, else a box the person need not change would hold back every press.
        if (standing !== undefined) flushSync(() => setEnded(standing));
        // One check for a held press and a live one, rather than React Aria's `aria` behaviour, which judges as one types.
        if (pressed.reportValidity()) onSend(new FormData(pressed));
        else scrollToFaultedBox(pressed);
      }}>
      <Rules value={held}>
        <Faults value={standing}>
          {children}
          {/* In an element of their own, so that a refused one marks no box: `judgedFor` looks beside a hidden input. */}
          <div hidden>
            {Object.entries(carry).map(([name, value]) => (
              <input
                key={name}
                type="hidden"
                name={name}
                value={value}
              />
            ))}
          </div>
        </Faults>
      </Rules>
    </Form>
  );
}
