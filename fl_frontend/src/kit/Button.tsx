"use client";

import { useId, useRef, useState } from "react";

import { Button as AriaButton } from "react-aria-components/Button";
import { ProgressBar } from "react-aria-components/ProgressBar";
import { useInteractOutside } from "react-aria/useInteractOutside";

import { COPY } from "@/core/copy/shared";

import { buttonLook } from "./buttonStyles";
import { Icon } from "./Icon";
import { Tooltip } from "./Tooltip";
import { useOpenUntilHidden } from "./useOpenUntilHidden";

import type { Copy } from "@/core/copy";
import type { MouseEvent, ReactElement, RefObject } from "react";
import type { PressEvent } from "react-aria-components/Button";
import type { IconName } from "./Icon";

type Act = {
  onPress?: () => void;
  type?: "button" | "submit";
  /** The act is under way: a spinner joins the label, which stays as it is, and a press does nothing. */
  isBusy?: boolean;
  /** `close` closes the dialog, the sheet or the toast the button stands in, through React Aria's slot for it. */
  slot?: "close";
  /**
   * Why the act cannot run, on a dialog's trigger only where the trigger refuses to open while it stands, as the kit's
   * dialogs do, since the press opens the dialog too; `true` locks it with no reason where the lock line says one.
   */
  locked?: Copy | true;
  /** The edge the reason opens from: an act's at a row's end unless it stands at a column's start. */
  lockedEdge?: "start" | "end";
};

type ButtonProps =
  | (Act & {
      variant: "primary" | "secondary" | "danger" | "dangerOutline" | "quiet";
      label: Copy;
      /** Closed for input still missing, which the fields beside it show; an act with a reason of its own is `locked`. */
      isDisabled?: boolean;
      /** A glyph before the label, such as the filter's; the spinner takes its place while busy. */
      leadingIcon?: IconName;
      /** A split button's main part, its end squared against the part opening the menu. */
      joined?: true;
      icon?: never;
      /** The id of the words that describe the act, such as the notice a form's send rests on. */
      "aria-describedby"?: string;
    })
  /**
   * An icon alone, its `label` shown by the tooltip, closed by `locked` alone, since a disabled trigger's tooltip never
   * opens and an icon without it says nothing.
   */
  | (Act & {
      icon: IconName;
      label: Copy;
      /** The part opening a split button's menu, in the primary fill of the main part it is squared against. */
      joined?: true;
      variant?: never;
      leadingIcon?: never;
      isDisabled?: never;
      "aria-expanded"?: boolean;
      "aria-controls"?: string;
    });

/** The one sign that an act is under way, beside a busy button's label and under a code being checked. */
export function Spinner() {
  return (
    <ProgressBar
      isIndeterminate
      aria-label={COPY.shared.loading}>
      <Icon
        glyph="loading"
        size={16}
        spinning
      />
    </ProgressBar>
  );
}

/** What a locked button's reason hands it: the press answering with the reason, and the button a press outside it leaves. */
type ReasonPress = { ref: RefObject<HTMLButtonElement | null>; onPress: () => void };

/**
 * A locked act's reason, opened by a press as well, since a touch raises no tooltip, and standing unseen for
 * `aria-describedby` too, since a tooltip describes its button only while it is open.
 */
function LockedReason({
  reason,
  reasonId,
  edge,
  name,
  children,
}: {
  reason: Copy | undefined;
  reasonId: string;
  edge: "start" | "end";
  /** The button's label, which the tooltip is handed until a first reason, since it asks for words even while off. */
  name: Copy;
  children: (press?: ReasonPress) => ReactElement;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const [isOpen, setOpen] = useOpenUntilHidden();
  const [isHeld, setHeld] = useState(false);
  // The last reason, which the tooltip keeps while it fades as the lock lifts.
  const [said, setSaid] = useState(reason ?? name);
  if (reason !== undefined && reason !== said) setSaid(reason);
  const onOpenChange = (open: boolean) => {
    if (!open) setHeld(false);
    setOpen(open);
  };
  // A lifted lock closes its reason, which no blur does while the tooltip is off, so a later lock never shows it unasked.
  if (reason === undefined && isOpen) onOpenChange(false);
  const onPress = () => {
    setHeld(!isHeld);
    setOpen(!isHeld);
  };
  const close = () => onOpenChange(false);
  // At the press's start too: the hook's own end waits on a click, which a phone's tap on nothing need not send.
  useInteractOutside({ ref, isDisabled: !isOpen, onInteractOutside: close, onInteractOutsideStart: close });
  return (
    <>
      <Tooltip
        label={said}
        placement={`top ${edge}`}
        isDisabled={reason === undefined}
        held={{ isOpen, onOpenChange }}>
        {children(reason === undefined ? undefined : { ref, onPress })}
      </Tooltip>
      {reason !== undefined && (
        <span
          id={reasonId}
          hidden>
          {reason}
        </span>
      )}
    </>
  );
}

/** Whether the focus is in a text box, which a date or a combo box is not, since each finishes its value as it is left. */
const isInTextBox = () => document.activeElement?.matches('input:not([role="combobox"]), textarea') === true;

/** The one control that acts. */
export function Button(props: ButtonProps) {
  const { onPress, type = "button", isDisabled = false, isBusy = false, label, slot, locked, lockedEdge = "end" } = props;
  const reasonId = useId();
  // Whether this press leaves a text box only as it ends: left as it starts, the box is judged then, and its message
  // coming or going moves the button from under the pointer. Enter in the box presses too, and never leaves it.
  const keepsBox = useRef(false);
  const isLocked = locked !== undefined;
  const reason = locked === true ? undefined : locked;
  // `aria-disabled` rather than `isDisabled`, which takes the focus and the hover the reason opens on, and a locked
  // submit button is a plain one, or the form's Enter would send it.
  const act = {
    type: isLocked ? "button" : type,
    slot,
    onPress: isLocked
      ? undefined
      : ({ target }: PressEvent) => {
          // Ahead of the submit, so the browser judges the text box left, whose message would else be the last press's.
          if (keepsBox.current && target instanceof HTMLElement) target.focus({ preventScroll: true });
          keepsBox.current = false;
          onPress?.();
        },
    onMouseDown:
      type === "submit" && !isLocked
        ? (event: MouseEvent) => {
            keepsBox.current = isInTextBox();
            if (keepsBox.current) event.preventDefault();
          }
        : undefined,
    isDisabled: !isLocked && isDisabled,
    isPending: isBusy,
    "aria-disabled": isLocked || undefined,
  } as const;
  const described = (given?: string) => (reason !== undefined ? [given, reasonId].filter((id) => id !== undefined).join(" ") : given);

  const draw = (press?: ReasonPress) =>
    props.icon !== undefined ? (
      <AriaButton
        data-kit-focus="ring"
        {...act}
        {...press}
        aria-label={label}
        aria-expanded={props["aria-expanded"]}
        aria-controls={props["aria-controls"]}
        aria-describedby={described()}
        className={buttonLook({ look: props.joined ? "primary" : "icon", joined: props.joined && "menu", host: "aria", locked: isLocked })}>
        {isBusy ? (
          <Spinner />
        ) : (
          <Icon
            glyph={props.icon}
            size={16}
          />
        )}
      </AriaButton>
    ) : (
      <AriaButton
        data-kit-focus="ring"
        {...act}
        {...press}
        aria-describedby={described(props["aria-describedby"])}
        className={buttonLook({ look: props.variant, joined: props.joined && "main", host: "aria", locked: isLocked })}>
        {isBusy ? (
          <Spinner />
        ) : (
          props.leadingIcon !== undefined && (
            <Icon
              glyph={props.leadingIcon}
              size={16}
            />
          )
        )}
        {label}
      </AriaButton>
    );

  // An icon's name closes on a press, which a held tooltip cannot, so an icon alone is drawn anew as a reason comes.
  if (props.icon !== undefined && reason === undefined) return <Tooltip label={label}>{draw()}</Tooltip>;
  // One tree whether locked or not, so that a button its own act locks or frees stays one element and keeps the focus.
  return (
    <LockedReason
      reason={reason}
      reasonId={reasonId}
      edge={lockedEdge}
      name={label}>
      {draw}
    </LockedReason>
  );
}
