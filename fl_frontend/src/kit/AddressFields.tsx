import { COPY } from "@/core/copy/shared";

import { FieldPair } from "./FieldPair";
import { TextField } from "./TextField";

import type { Copy } from "@/core/copy";

const WORDS = COPY.shared.address;

/** An address's boxes, by the names they post under. */
type AddressField = "street" | "house_number" | "postcode" | "district" | "city";

/**
 * An address's boxes, the postcode before its town as a German address writes it, and without a draft a new address
 * starting in the league's town.
 */
export function AddressFields({
  draft,
  box,
  streetDescription,
}: {
  draft?: { values: Readonly<Record<AddressField, string>>; set: (field: AddressField, value: string) => void };
  box?: (field: AddressField) => { name: string; defaultValue?: string; onChange: (value: string) => void };
  streetDescription?: Copy;
}) {
  const bound = (field: AddressField) => {
    if (draft !== undefined) return { name: field, value: draft.values[field], onChange: (value: string) => draft.set(field, value) };
    const held: { name: string; defaultValue?: string; onChange?: (value: string) => void } = box?.(field) ?? { name: field };
    return field === "city" ? { ...held, defaultValue: held.defaultValue ?? WORDS.cityDefault } : held;
  };
  return (
    <>
      <FieldPair>
        <TextField
          label={WORDS.street}
          description={streetDescription}
          kind="text"
          {...bound("street")}
        />
        <TextField
          label={WORDS.houseNumber}
          holds={5}
          kind="text"
          {...bound("house_number")}
        />
      </FieldPair>
      <FieldPair>
        <TextField
          label={WORDS.postcode}
          holds={5}
          kind="digits"
          {...bound("postcode")}
        />
        <TextField
          label={WORDS.city}
          kind="text"
          {...bound("city")}
        />
      </FieldPair>
      <TextField
        label={WORDS.district}
        kind="text"
        {...bound("district")}
      />
    </>
  );
}
