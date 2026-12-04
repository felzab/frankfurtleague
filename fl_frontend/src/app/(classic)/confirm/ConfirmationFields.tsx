"use client";

import { useId, useState } from "react";

import { COPY } from "@/core/copy/shared";
import { Checkbox } from "@/kit/Checkbox";
import { ConsentLine } from "@/kit/ConsentLine";
import { DateField } from "@/kit/DateField";
import { RadioGroup } from "@/kit/RadioGroup";

import type { ScopeWording, SwitchWording } from "@/core/consentWordings";
import type { Copy } from "@/core/copy";
import type { CalendarDay } from "@/core/format";

/** The scope is asked with no answer chosen, since a choice resting on one records a consent nobody gave. */
type Consent = { name: "scope"; wording: ScopeWording } | { name: "whatsapp"; wording: SwitchWording };

export function ConfirmationFields({
  consent,
  media,
  ageCheck,
  earliestBirth,
  latestBirth,
  mediaLatestBirth,
}: {
  consent: Consent;
  media: SwitchWording;
  /** What the date is asked for, said beside the date, since Art. 13 asks the purpose where the data is collected. */
  ageCheck?: Copy;
  earliestBirth: CalendarDay;
  latestBirth: CalendarDay;
  mediaLatestBirth: CalendarDay;
}) {
  const [birthDate, setBirthDate] = useState<CalendarDay | null>(null);
  const consentLine = useId();
  const mediaLine = useId();
  // With no date the age is unknown, and a consent offered then is one the write refuses anybody below its floor.
  const mediaOffered = birthDate !== null && birthDate <= mediaLatestBirth;

  return (
    <>
      <DateField
        label={COPY.shared.facts.birthday}
        name="birth_date"
        {...(ageCheck === undefined ? {} : { description: ageCheck })}
        minValue={earliestBirth}
        maxValue={latestBirth}
        value={birthDate}
        onChange={setBirthDate}
      />
      {consent.name === "scope" ? (
        <RadioGroup
          label={{ record: consent.wording.question }}
          aria-describedby={consentLine}
          name="scope"
          choices={(["kader_public", "internal"] as const).map((value) => ({ id: value, label: { record: consent.wording.options[value] } }))}
        />
      ) : (
        <Checkbox
          label={{ record: consent.wording.label }}
          aria-describedby={consentLine}
          name="whatsapp"
        />
      )}
      <ConsentLine
        id={consentLine}
        line={consent.wording.line}
      />
      {mediaOffered && (
        <>
          <Checkbox
            label={{ record: media.label }}
            aria-describedby={mediaLine}
            name="media"
          />
          <ConsentLine
            id={mediaLine}
            line={media.line}
          />
        </>
      )}
    </>
  );
}
