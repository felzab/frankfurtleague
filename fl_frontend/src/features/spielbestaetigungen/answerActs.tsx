import "server-only";

import { boxRulesOf } from "@/core/action";
import { COPY } from "@/core/copy/shared";
import { dayOf, timeOf } from "@/core/format";
import { SERVER_COPY } from "@/core/serverCopy";
import { adminSpielName, whenOf } from "@/features/spiele/blocks";

import { enterZusage } from "./enterZusage";
import { VorschlagActs } from "./VorschlagActs";
import { ZusageDialog } from "./ZusageDialog";

import type { FLSpielbestaetigungAppointment, FLSpielJoinedAdmin } from "@/core/generated/client/types";
import type { OpenParty } from "./ZusageDialog";

const WORDS = SERVER_COPY.overview;

type OpenVorschlag = { vorschlag: FLSpielbestaetigungAppointment; reason: string | null };

/** „Zusage eintragen“ for the parties still to answer, built once so the Übersicht and the match editor ask the same. */
export function zusageAct(parties: readonly [OpenParty, ...OpenParty[]], spiel: FLSpielJoinedAdmin) {
  return (
    <ZusageDialog
      parties={parties}
      spiel={{ name: adminSpielName(spiel), when: whenOf(spiel) }}
      run={enterZusage}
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
  // The club's reason, which the administrator weighs before granting its proposal or turning it down.
  const reason = offered.reason === null ? [] : [{ label: COPY.shared.reason, value: { record: offered.reason } }];
  return (
    <VorschlagActs
      id={id}
      adopt={{
        consequence: WORDS.adoptConsequence,
        facts: [{ label: COPY.shared.facts.before, value: from }, { label: COPY.shared.facts.after, value: to }, ...reason],
      }}
      discard={{
        consequence: WORDS.discardConsequence,
        facts: [{ label: COPY.spielplan.appointment, value: from }, { label: COPY.spielplan.vorschlag, value: to }, ...reason],
      }}
    />
  );
}
