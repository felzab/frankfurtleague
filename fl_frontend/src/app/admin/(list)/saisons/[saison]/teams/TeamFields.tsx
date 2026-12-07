import { COPY } from "@/core/copy/shared";
import { schulformOptions } from "@/features/teams/options";
import { SHORTHAND_LENGTH } from "@/features/teams/team";
import { AddressFields } from "@/kit/AddressFields";
import { FieldGroup } from "@/kit/FieldGroup";
import { Select } from "@/kit/Select";
import { TextField } from "@/kit/TextField";

/** A new club's own fields: its group and colour are a season's, which the entry asks. */
export function TeamFields() {
  return (
    <>
      <TextField
        label={COPY.shared.name}
        name="name"
        kind="text"
      />
      <TextField
        label={COPY.team.shorthand}
        name="shorthand"
        holds={5}
        kind="text"
        description={COPY.team.shorthandDescription(SHORTHAND_LENGTH)}
      />
      <TextField
        label={COPY.team.fullName}
        name="full_name"
        kind="text"
      />
      <Select
        label={COPY.team.schulform}
        name="schulform"
        options={schulformOptions()}
        defaultValue=""
      />
      <FieldGroup name={COPY.shared.address.title}>
        <AddressFields />
      </FieldGroup>
      <TextField
        label={COPY.team.website}
        name="website_url"
        kind="url"
      />
    </>
  );
}
