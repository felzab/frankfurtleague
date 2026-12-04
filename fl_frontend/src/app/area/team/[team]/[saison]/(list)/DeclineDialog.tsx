import { boxRulesOf } from "@/core/action";
import { AREA_COPY } from "@/core/copy/area";
import { COPY } from "@/core/copy/shared";
import { DateField } from "@/kit/DateField";
import { Dialog } from "@/kit/Dialog";
import { FieldGroup } from "@/kit/FieldGroup";
import { FieldPair } from "@/kit/FieldPair";
import { TextField } from "@/kit/TextField";
import { TimeField } from "@/kit/TimeField";

import { declineSpielbestaetigung } from "./answerSpielbestaetigung";

import type { Words } from "@/core/copy";
import type { CalendarDay } from "@/core/format";

/** The day's box takes no day before today, which the backend refuses, so a past day is marked before anything is sent. */
export function DeclineDialog({ id, spiel, today }: { id: string; spiel: Words; today: CalendarDay }) {
  return (
    <Dialog
      title={COPY.shared.withObject(COPY.spielplan.appointment, "decline")}
      act={{ verb: "decline" }}
      // A refusal is the dialog's destroying act: the red fill every destroying press takes.
      tone="danger"
      lead={spiel}
      run={declineSpielbestaetigung}
      rules={boxRulesOf(declineSpielbestaetigung)}
      carry={{ id }}
      consequence={AREA_COPY.team.declineConsequence}
      trigger={{ label: COPY.shared.verb.decline }}>
      <FieldGroup name={COPY.spielplan.vorschlag}>
        <FieldPair>
          <DateField
            label={COPY.spielplan.fact.date}
            name="date"
            minValue={today}
          />
          <TimeField
            label={COPY.spielplan.fact.time}
            name="time"
          />
        </FieldPair>
      </FieldGroup>
      <TextField
        label={COPY.shared.reason}
        name="reason"
        kind="paragraph"
        description={COPY.shared.noNames}
      />
    </Dialog>
  );
}
