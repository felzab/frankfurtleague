"use client";

import { useId, useRef } from "react";

import { Button as AriaButton } from "react-aria-components/Button";
import { ProgressBar } from "react-aria-components/ProgressBar";
import { useInteractOutside } from "react-aria/useInteractOutside";

import { COPY } from "@/core/copy/shared";

import { buttonLook } from "./buttonStyles";
import { Icon } from "./Icon";
import { Tooltip } from "./Tooltip";
import { useOpenUntilHidden } from "./useOpenUntilHidden";

import type { Copy } from "@/core/copy";
import type { ReactElement, RefObject } from "react";
import type { IconName } from "./Icon";

type Act = {
  onPress?: () => void;
  type?: "button" | "submit";
  /** The act is under way: a spinner joins the label, which stays as it is, and a press does nothing. */
  isBusy?: boolean;
  /** `close` closes the dialog, the sheet or the toast the button stands in, through React Aria's slot for it. */
  slot?: "close";
  /**
   * Why the act cannot run, never on a dialog's trigger, since React Aria merges press responders so that a press would
   * open the dialog as well; `true` locks it with no reason where the editor's lock line already says one.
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
  children,
}: {
  reason: Copy;
  reasonId: string;
  edge: "start" | "end";
  children: (press: ReasonPress) => ReactElement;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const [isOpen, setOpen] = useOpenUntilHidden();
  const isHeld = useRef(false);
  const onOpenChange = (open: boolean) => {
    if (!open) isHeld.current = false;
    setOpen(open);
  };
  const onPress = () => {
    isHeld.current = !isHeld.current;
    setOpen(isHeld.current);
  };
  const close = () => onOpenChange(false);
  // At the press's start too: the hook's own end waits on a click, which a phone's tap on nothing need not send.
  useInteractOutside({ ref, isDisabled: !isOpen, onInteractOutside: close, onInteractOutsideStart: close });
  return (
    <>
      <Tooltip
        label={reason}
        placement={`top ${edge}`}
        held={{ isOpen, onOpenChange }}>
        {children({ ref, onPress })}
      </Tooltip>
      <span
        id={reasonId}
        hidden>
        {reason}
      </span>
    </>
  );
}

/** The one control that acts. */
export function Button(props: ButtonProps) {
  const { onPress, type = "button", isDisabled = false, isBusy = false, label, slot, locked, lockedEdge = "end" } = props;
  const reasonId = useId();
  const isLocked = locked !== undefined;
  const reason = locked === true ? undefined : locked;
  // `aria-disabled` rather than `isDisabled`, which takes the focus and the hover the reason opens on, and a locked
  // submit button is a plain one, or the form's Enter would send it.
  const act = {
    type: isLocked ? "button" : type,
    slot,
    onPress: isLocked ? undefined : onPress,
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
        className={buttonLook({ look: "icon", host: "aria", locked: isLocked })}>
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
        className={buttonLook({ look: props.variant, host: "aria", locked: isLocked })}>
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

  if (reason !== undefined)
    return (
      <LockedReason
        reason={reason}
        reasonId={reasonId}
        edge={lockedEdge}>
        {draw}
      </LockedReason>
    );
  return props.icon !== undefined ? <Tooltip label={label}>{draw()}</Tooltip> : draw();
}
