import { ADMIN_COPY } from "@/core/copy/admin";
import { COPY } from "@/core/copy/shared";
import { AddressFields } from "@/kit/AddressFields";
import { FieldGroup } from "@/kit/FieldGroup";
import { TextField } from "@/kit/TextField";

const WORDS = ADMIN_COPY.spielort;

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
        label={WORDS.mietpreis}
        name="default_mietpreis"
        holds={5}
        kind="digits"
        unit={COPY.shared.unit.euro}
      />
      <FieldGroup name={COPY.shared.address.title}>
        <AddressFields />
      </FieldGroup>
    </>
  );
}
