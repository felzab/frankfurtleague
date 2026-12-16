"use client";

import { useId } from "react";

import { COPY } from "@/core/copy/shared";
import { Checkbox } from "@/kit/Checkbox";
import { DateField } from "@/kit/DateField";
import { EinwilligungLine } from "@/kit/EinwilligungLine";
import { RadioGroup } from "@/kit/RadioGroup";
import { TextField } from "@/kit/TextField";

import type { Copy } from "@/core/copy";
import type { ScopeWording, SwitchWording } from "@/core/einwilligungWordings";
import type { CalendarDay } from "@/core/format";

/** The scope is asked with no answer chosen, since a choice resting on one records a consent nobody gave. */
type Einwilligung = { name: "scope"; wording: ScopeWording } | { name: "whatsapp"; wording: SwitchWording };

/** A referee's own: the declaration of a licence, its sentence and the line saying who sees the licence, and when. */
type Schein = { label: Copy; line: Copy };

export function ConfirmationFields({
  einwilligung,
  media,
  minimumAge,
  earliestBirth,
  latestBirth,
  schiedsrichter,
}: {
  einwilligung: Einwilligung;
  media: SwitchWording;
  minimumAge: number;
  earliestBirth: CalendarDay;
  latestBirth: CalendarDay;
  /** A referee's confirmation: their names and number, which only an address entered, and the licence they declare. */
  schiedsrichter?: Schein;
}) {
  const einwilligungLine = useId();
  const mediaLine = useId();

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
      {einwilligung.name === "scope" ? (
        <RadioGroup
          label={{ record: einwilligung.wording.question }}
          aria-describedby={einwilligungLine}
          name="scope"
          choices={(["kader_public", "internal"] as const).map((value) => ({
            id: value,
            label: { record: einwilligung.wording.options[value] },
          }))}
        />
      ) : (
        <Checkbox
          label={{ record: einwilligung.wording.label }}
          aria-describedby={einwilligungLine}
          name="whatsapp"
        />
      )}
      <EinwilligungLine
        id={einwilligungLine}
        line={einwilligung.wording.line}
      />
      <Checkbox
        label={{ record: media.label }}
        aria-describedby={mediaLine}
        name="media"
      />
      <EinwilligungLine
        id={mediaLine}
        line={media.line}
      />
      {/* Below both consents, which stay together, and the last field before the press. */}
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
