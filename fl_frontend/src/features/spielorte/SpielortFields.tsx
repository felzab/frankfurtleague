import { COPY } from "@/core/copy/shared";
import { AddressFields } from "@/kit/AddressFields";
import { FieldGroup } from "@/kit/FieldGroup";
import { TextField } from "@/kit/TextField";

/** A new venue's inputs, which every dialog creating a venue shares. */
export function SpielortFields({
  name,
}: {
  /** The name typed into the match editor's venue field before its create entry was chosen. */
  name?: string;
}) {
  return (
    <>
      <TextField
        label={COPY.shared.name}
        name="name"
        kind="text"
        defaultValue={name}
      />
      <TextField
        label={COPY.shared.mietpreis}
        name="default_mietpreis"
        holds={5}
        kind="digits"
        unit={COPY.shared.unit.euro}
      />
      <FieldGroup name={COPY.shared.address.title}>
        <AddressFields />
      </FieldGroup>
      <TextField
        label={COPY.spielplan.fact.spielortNote}
        name="note"
        kind="paragraph"
        description={COPY.shared.noNames}
      />
    </>
  );
}
