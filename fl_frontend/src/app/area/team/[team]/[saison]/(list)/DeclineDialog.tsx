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

import type { Copy, Words } from "@/core/copy";
import type { CalendarDay } from "@/core/format";

/**
 * The day's box offers only days the backend accepts, so any other is marked before anything is sent; `locked` names
 * why the person's seat may not answer, its press then opening nothing.
 */
export function DeclineDialog({
  id,
  spiel,
  earliest,
  latest,
  locked,
}: {
  id: string;
  spiel: Words;
  earliest: CalendarDay;
  latest: CalendarDay | null;
  locked: Copy | undefined;
}) {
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
      trigger={{ label: COPY.shared.verb.decline, ...(locked === undefined ? {} : { locked }) }}>
      <FieldGroup name={COPY.spielplan.vorschlag}>
        <FieldPair>
          <DateField
            label={COPY.spielplan.fact.date}
            name="date"
            minValue={earliest}
            {...(latest === null ? {} : { maxValue: latest })}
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
