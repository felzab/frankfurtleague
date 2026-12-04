import { boxRulesOf } from "@/core/action";
import { AREA_COPY } from "@/core/copy/area";
import { COPY } from "@/core/copy/shared";
import { Dialog } from "@/kit/Dialog";
import { PressAct } from "@/kit/PressAct";
import { TextField } from "@/kit/TextField";

import { agreeEinsatz, declineEinsatz } from "./answerEinsatz";

import type { Words } from "@/core/copy";

const TITLE = COPY.shared.withObject(AREA_COPY.schiedsrichter.einsatz, "decline");

/** Neither answer takes the passkey touch. */
export function EinsatzActs({ id, spiel }: { id: string; spiel: Words }) {
  return (
    <>
      <PressAct
        act={{ verb: "agree" }}
        run={agreeEinsatz}
        payload={{ id }}
      />
      <Dialog
        title={TITLE}
        act={{ verb: "decline" }}
        // A refusal is the dialog's destroying act: the red fill every destroying press takes.
        tone="danger"
        lead={spiel}
        run={declineEinsatz}
        rules={boxRulesOf(declineEinsatz)}
        carry={{ id }}
        trigger={{ label: COPY.shared.verb.decline }}>
        <TextField
          label={COPY.shared.reason}
          name="reason"
          kind="paragraph"
          description={COPY.shared.noNames}
        />
      </Dialog>
    </>
  );
}
