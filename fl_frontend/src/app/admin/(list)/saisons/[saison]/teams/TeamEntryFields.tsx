import { ADMIN_COPY } from "@/core/copy/admin";
import { COPY } from "@/core/copy/shared";
import { FieldGroup } from "@/kit/FieldGroup";
import { Select } from "@/kit/Select";

import type { Option } from "@/kit/OptionList";

export function TeamEntryFields({
  saison,
  teams,
  gruppen,
  colours,
}: {
  saison: string;
  /** Every club still in the league holding no row of the season. */
  teams: readonly Option[];
  gruppen: readonly Option[];
  colours: readonly Option[];
}) {
  return (
    <>
      <Select
        label={COPY.shared.facts.team}
        name="team_id"
        options={teams}
      />
      <FieldGroup name={ADMIN_COPY.team.inSaison(saison)}>
        <Select
          label={COPY.team.gruppe}
          name="gruppe"
          options={gruppen}
        />
        <Select
          label={COPY.team.trikotFarbe}
          name="trikot_farbe"
          options={colours}
          defaultValue=""
        />
      </FieldGroup>
    </>
  );
}
