import { ADMIN_COPY } from "@/core/copy/admin";
import { COPY } from "@/core/copy/shared";
import { Select } from "@/kit/Select";
import { TextField } from "@/kit/TextField";

import type { Option } from "@/kit/OptionList";

/** The address first, as the one thing the referee confirms at: they give their name and telephone number there. */
export function SchiedsrichterFields({
  teams,
}: {
  /** „Keines“, then every club still in the league. */
  teams: readonly Option[];
}) {
  return (
    <>
      <TextField
        label={COPY.shared.emailAddress}
        name="email"
        kind="email"
      />
      <Select
        label={COPY.shared.facts.team}
        name="team_id"
        description={ADMIN_COPY.schiedsrichter.teamDescription}
        options={teams}
        defaultValue=""
      />
      <TextField
        label={COPY.shared.payment}
        name="default_payment"
        holds={5}
        kind="digits"
        unit={COPY.shared.unit.euro}
      />
    </>
  );
}
