"use client";

import { useState, useTransition } from "react";

import { COPY } from "@/core/copy/shared";
import { Dialog } from "@/kit/Dialog";
import { useLocked } from "@/kit/draftUnsaved";
import { MailRow } from "@/kit/MailRow";
import { usePressAct } from "@/kit/PressAct";
import { SideActs } from "@/kit/SideActs";
import { TextField } from "@/kit/TextField";

import type { ActionAnswer, DryRunAction } from "@/core/action";
import type { BoxRules } from "@/core/boxRules";
import type { FLKontaktpersonAdmin, FLKontaktSeat } from "@/core/generated/client/types";
import type { SideAct } from "@/kit/SideActs";
import type { ReactNode } from "react";

const EDIT = COPY.shared.withObject(COPY.team.seat, "edit");
const SEND = COPY.shared.withObject(COPY.shared.link, "send");
const ACT = { verb: "save" } as const;

/**
 * A seat row's acts, „Link senden“ while its person owes an answer and „Sitz bearbeiten“, whose write is behind the
 * passkey touch since it hands the team's panel to the address it stores.
 */
export function SeatActs<Key>({
  seats,
  person,
  rules,
  write,
  carry,
  holder,
  link,
  mail,
  children,
}: {
  /** Every seat the row's person holds. */
  seats: readonly FLKontaktSeat[];
  /** `null` on an emptied seat. */
  person: Pick<FLKontaktpersonAdmin, "first_name" | "last_name" | "email" | "phone"> | null;
  /** What the browser's pass holds the boxes to: the write's lane's rules, read on the server. */
  rules: BoxRules;
  /** The seat's write, whose dry run its dialog's press sends before the touch. */
  write: DryRunAction<FormData>;
  /** What the dialog posts beside its boxes: the seat and the version the page read. */
  carry: Readonly<Record<string, string>>;
  /** The address the page was drawn for, which the touch and the seat's write post. */
  holder: string;
  /** The fresh link's press, `null` while the seat waits on nobody. */
  link: { send: (key: Key) => Promise<ActionAnswer>; seat: Key } | null;
  /** The mail a newly seated person gets: an application's seat and a team's send their own. */
  mail: "bewerbung_confirmation" | "kontakt_confirmation";
  /** The boxes this record's seat holds beside the person's. */
  children?: ReactNode;
}) {
  // Both acts wait for an unsaved draft, since the seat's write raises the count the draft's save sends.
  const unsaved = useLocked(undefined);
  const sending = usePressAct(COPY.shared.toast.linkSent);
  const [isEditing, setEditing] = useState(false);
  // The seat's write runs after its dialog closed, so the edit's button or the row's „⋯“ shows it running.
  const writing = useTransition();
  const [isWriting] = writing;

  const send: SideAct | null =
    link === null
      ? null
      : {
          label: SEND,
          isBusy: sending.isBusy,
          ...(unsaved === undefined ? {} : { locked: unsaved }),
          onPress: () => sending.press(() => link.send(link.seat)),
        };
  const edit: SideAct = {
    label: EDIT,
    isBusy: isWriting,
    ...(unsaved === undefined ? {} : { locked: unsaved }),
    onPress: () => setEditing(true),
  };

  return (
    <SideActs acts={send === null ? [edit] : [send, edit]}>
      {/* Held closed while the edit is locked: nothing opens it then. */}
      <Dialog
        title={EDIT}
        lead={COPY.team.seatsHeld(seats)}
        act={ACT}
        run={write}
        rules={rules}
        carry={carry}
        touch={{ holder }}
        mail={
          <MailRow
            kind={mail}
            case="default"
          />
        }
        open={{ isOpen: isEditing, onOpenChange: setEditing }}
        transition={writing}>
        <TextField
          label={COPY.shared.firstName}
          name="first_name"
          kind="text"
          defaultValue={person?.first_name}
        />
        <TextField
          label={COPY.shared.lastName}
          name="last_name"
          kind="text"
          defaultValue={person?.last_name}
        />
        <TextField
          label={COPY.shared.emailAddress}
          name="email"
          kind="email"
          defaultValue={person?.email}
        />
        <TextField
          label={COPY.shared.facts.phone}
          name="phone"
          kind="tel"
          defaultValue={person?.phone}
        />
        {children}
      </Dialog>
    </SideActs>
  );
}
