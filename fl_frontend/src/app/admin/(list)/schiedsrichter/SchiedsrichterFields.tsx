import { ADMIN_COPY } from "@/core/copy/admin";
import { COPY } from "@/core/copy/shared";
import { FieldGroup } from "@/kit/FieldGroup";
import { TextField } from "@/kit/TextField";

const FACTS = COPY.shared.facts;

/** The fields stand in the order of the editor's boxes, as a new venue's follow its editor's. */
export function SchiedsrichterFields() {
  return (
    <>
      <TextField
        label={COPY.shared.name}
        name="name"
        kind="text"
      />
      <TextField
        label={FACTS.school}
        name="schule"
        kind="text"
      />
      <TextField
        label={COPY.shared.payment}
        name="default_payment"
        holds={5}
        kind="digits"
        unit={COPY.shared.unit.euro}
      />
      <FieldGroup name={ADMIN_COPY.schiedsrichter.kontaktData}>
        <TextField
          label={COPY.shared.emailAddress}
          name="email"
          kind="email"
        />
        <TextField
          label={FACTS.phone}
          name="phone"
          kind="tel"
        />
      </FieldGroup>
    </>
  );
}
