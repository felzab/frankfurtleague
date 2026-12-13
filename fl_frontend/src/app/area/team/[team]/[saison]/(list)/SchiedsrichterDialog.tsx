import { boxRulesOf } from "@/core/action";
import { COPY } from "@/core/copy/shared";
import { Dialog } from "@/kit/Dialog";
import { TextField } from "@/kit/TextField";

import { enterSchiedsrichter } from "./enterSchiedsrichter";

/** The address alone: the referee gives their name and telephone number on their confirmation, and the league the fee. */
export function SchiedsrichterDialog({ team, saison }: { team: string; saison: string }) {
  return (
    <Dialog
      title={COPY.shared.withObject(COPY.shared.schiedsrichter, "enter")}
      act={{ verb: "enter", object: COPY.shared.schiedsrichter }}
      run={enterSchiedsrichter}
      rules={boxRulesOf(enterSchiedsrichter)}
      carry={{ team_id: team, saison_id: saison }}
      trigger={{ label: COPY.shared.verb.enter }}>
      <TextField
        label={COPY.shared.emailAddress}
        name="email"
        kind="email"
      />
    </Dialog>
  );
}
