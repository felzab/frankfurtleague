"use client";

import { useId } from "react";

import { COPY } from "@/core/copy/shared";
import { Checkbox } from "@/kit/Checkbox";
import { DateField } from "@/kit/DateField";
import { EinwilligungLine } from "@/kit/EinwilligungLine";
import { RadioGroup } from "@/kit/RadioGroup";

import type { ScopeWording, SwitchWording } from "@/core/einwilligungWordings";
import type { CalendarDay } from "@/core/format";

/** The scope is asked with no answer chosen, since a choice resting on one records a consent nobody gave. */
type Einwilligung = { name: "scope"; wording: ScopeWording } | { name: "whatsapp"; wording: SwitchWording };

export function ConfirmationFields({
  einwilligung,
  media,
  minimumAge,
  earliestBirth,
  latestBirth,
}: {
  einwilligung: Einwilligung;
  media: SwitchWording;
  /** The youngest age the answer takes, which the birth date's description states. */
  minimumAge: number;
  earliestBirth: CalendarDay;
  latestBirth: CalendarDay;
}) {
  const einwilligungLine = useId();
  const mediaLine = useId();

  return (
    <>
      <DateField
        label={COPY.shared.facts.birthday}
        description={COPY.shared.ageFloor(minimumAge)}
        name="birth_date"
        minValue={earliestBirth}
        maxValue={latestBirth}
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
    </>
  );
}
