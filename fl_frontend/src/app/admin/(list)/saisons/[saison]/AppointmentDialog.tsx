import { boxRulesOf } from "@/core/action";
import { COPY } from "@/core/copy/shared";
import { setAppointment } from "@/features/spiele/saveSpiel";
import { DateField } from "@/kit/DateField";
import { Dialog } from "@/kit/Dialog";
import { FieldPair } from "@/kit/FieldPair";
import { TimeField } from "@/kit/TimeField";

import type { CalendarDay, TimeOfDay } from "@/core/format";

const ACT = { verb: "set", object: COPY.spielplan.appointment } as const;
const TITLE = COPY.shared.withObject(ACT.object, ACT.verb);

/**
 * Saves through the match editor's own save at the version the Übersicht read, so a fixture changed since is refused
 * as stale rather than written over.
 */
export function AppointmentDialog({
  spiel,
  version,
  date,
  time,
}: {
  spiel: string;
  version: number;
  /** What the fixture already holds, so a row lacking only its time opens on its day. */
  date: CalendarDay | null;
  time: TimeOfDay | null;
}) {
  return (
    <Dialog
      title={TITLE}
      act={ACT}
      run={setAppointment}
      rules={boxRulesOf(setAppointment)}
      carry={{ id: spiel, version: String(version) }}
      trigger={{ label: TITLE }}>
      <FieldPair>
        <DateField
          label={COPY.spielplan.fact.date}
          name="date"
          defaultValue={date}
        />
        <TimeField
          label={COPY.spielplan.fact.time}
          name="time"
          defaultValue={time}
        />
      </FieldPair>
    </Dialog>
  );
}
