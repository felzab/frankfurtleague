import "server-only";

import { boxRulesOf } from "@/core/action";
import { COPY } from "@/core/copy/shared";
import { dayOf, timeOf } from "@/core/format";
import { SERVER_COPY } from "@/core/serverCopy";

import { enterZusage } from "./enterZusage";
import { VorschlagActs } from "./VorschlagActs";
import { ZusageDialog } from "./ZusageDialog";

import type { FLSpielbestaetigungAppointment } from "@/core/generated/client/types";
import type { OpenParty } from "./ZusageDialog";

const WORDS = SERVER_COPY.overview;

/** A club's standing proposal as the backend serves it beside its row: its slot, and the reason the club gave. */
type OpenVorschlag = { vorschlag: FLSpielbestaetigungAppointment; reason: string | null };

/** „Zusage eintragen“ for the parties still to answer, built once so the Übersicht and the match editor ask the same. */
export function zusageAct(parties: readonly [OpenParty, ...OpenParty[]]) {
  return (
    <ZusageDialog
      parties={parties}
      rules={boxRulesOf(enterZusage)}
    />
  );
}

/**
 * „Übernehmen“ and „Verwerfen“ on a club's standing proposal, the fixture standing at `slot`: each question names the
 * move or the date kept, the same on the Übersicht and in the match editor.
 */
export function vorschlagActs(id: string, slot: { date: string | null; time: string | null }, offered: OpenVorschlag) {
  const from = COPY.spielplan.when(dayOf(slot.date), timeOf(slot.time));
  const to = COPY.spielplan.when(dayOf(offered.vorschlag.date), timeOf(offered.vorschlag.time));
  return (
    <VorschlagActs
      id={id}
      adopt={{
        consequence: WORDS.adoptConsequence,
        facts: [
          { label: COPY.shared.facts.before, value: from },
          { label: COPY.shared.facts.after, value: to },
        ],
      }}
      discard={{
        consequence: WORDS.discardConsequence,
        // The club's reason, which the administrator weighs before turning its proposal down.
        facts: [
          { label: COPY.spielplan.appointment, value: from },
          { label: COPY.spielplan.vorschlag, value: to },
          ...(offered.reason === null ? [] : [{ label: COPY.shared.reason, value: { record: offered.reason } }]),
        ],
      }}
    />
  );
}
