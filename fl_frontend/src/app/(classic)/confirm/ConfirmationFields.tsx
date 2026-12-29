"use client";

import { COPY } from "@/core/copy/shared";
import { Checkbox } from "@/kit/Checkbox";
import { DateField } from "@/kit/DateField";
import { EinwilligungFields } from "@/kit/EinwilligungFields";
import { TextField } from "@/kit/TextField";

import type { Copy } from "@/core/copy";
import type { CurrentTextVersion } from "@/core/einwilligungWordings";
import type { CalendarDay } from "@/core/format";

/** A referee's own: the declaration of a licence, its sentence and the line saying who sees the licence, and when. */
type Schein = { label: Copy; line: Copy };

export function ConfirmationFields({
  textVersion,
  minimumAge,
  earliestBirth,
  latestBirth,
  schiedsrichter,
}: {
  textVersion: CurrentTextVersion;
  minimumAge: number;
  earliestBirth: CalendarDay;
  latestBirth: CalendarDay;
  /** A referee's confirmation: their names and number, which only an address entered, and the licence they declare. */
  schiedsrichter?: Schein;
}) {
  return (
    <>
      {schiedsrichter !== undefined && (
        <>
          <TextField
            label={COPY.shared.firstName}
            name="first_name"
            kind="text"
            autofill="given-name"
          />
          <TextField
            label={COPY.shared.lastName}
            name="last_name"
            kind="text"
            autofill="family-name"
          />
          <TextField
            label={COPY.shared.facts.phone}
            name="phone"
            kind="tel"
            autofill="tel"
          />
        </>
      )}
      <DateField
        label={COPY.shared.facts.birthday}
        description={COPY.shared.ageFloor(minimumAge)}
        name="birth_date"
        minValue={earliestBirth}
        maxValue={latestBirth}
        tooLate={COPY.shared.ageFloor(minimumAge)}
        hasCalendar={false}
      />
      <EinwilligungFields textVersion={textVersion} />
      {/* Below the consents, which stay together, and the last field before the press. */}
      {schiedsrichter !== undefined && (
        <Checkbox
          label={schiedsrichter.label}
          description={schiedsrichter.line}
          name="schein_held"
        />
      )}
    </>
  );
}
