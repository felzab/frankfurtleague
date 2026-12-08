import { boxRulesOf } from "@/core/action";
import { COPY } from "@/core/copy/shared";
import { acceptBewerbung } from "@/features/bewerbungen/acceptBewerbung";
import { Dialog } from "@/kit/Dialog";
import { MailRow } from "@/kit/MailRow";
import { TextField } from "@/kit/TextField";

import { declineBewerbung } from "./declineBewerbung";

import type { ReactNode } from "react";

const OBJECT = COPY.shared.bewerbung;

type Decided = { id: string; version: number };

/** The note is mailed as typed, so it holds no names. */
export function AcceptDialog({ id, version, children }: Decided & { children: ReactNode }) {
  return (
    <Dialog
      title={COPY.shared.withObject(OBJECT, "accept")}
      act={{ verb: "accept" }}
      run={acceptBewerbung}
      rules={boxRulesOf(acceptBewerbung)}
      carry={{ id, version: String(version) }}
      mail={
        <MailRow
          kind="bewerbung_zusage"
          case="default"
          note={
            <TextField
              label={COPY.shared.note}
              labelHidden
              name="note"
              kind="paragraph"
              description={COPY.shared.noNames}
            />
          }
        />
      }
      trigger={{ label: COPY.shared.verb.accept, variant: "primary" }}>
      {children}
    </Dialog>
  );
}

/** The reason is mailed as typed, so it holds no names. */
export function DeclineDialog({ id, version }: Decided) {
  return (
    <Dialog
      title={COPY.shared.withObject(OBJECT, "decline")}
      act={{ verb: "decline" }}
      // A refusal is the dialog's destroying act: the red fill every destroying press takes.
      tone="danger"
      run={declineBewerbung}
      rules={boxRulesOf(declineBewerbung)}
      carry={{ id, version: String(version) }}
      mail={
        <MailRow
          kind="bewerbung_absage"
          case="default"
        />
      }
      trigger={{ label: COPY.shared.verb.decline }}>
      <TextField
        label={COPY.shared.reason}
        name="reason"
        kind="paragraph"
        description={COPY.shared.noNames}
      />
    </Dialog>
  );
}
