"use client";

import { useState } from "react";

import { ADMIN_COPY } from "@/core/copy/admin";
import { COPY } from "@/core/copy/shared";
import { DateField } from "@/kit/DateField";
import { FieldRows } from "@/kit/FieldRows";

import type { CalendarDay } from "@/core/format";
import type { NextSaison } from "@/features/saisons/nextSaison";

const WORDS = ADMIN_COPY.dates;

export function CreateFields({ next }: { next: NextSaison }) {
  // The boxes post themselves with the dialog's form: the start is held for the season's name and as the floor the end's calendar offers.
  const [start, setStart] = useState<CalendarDay | null>(next.start);
  return (
    <FieldRows>
      <DateField
        label={WORDS.start}
        name="start_date"
        // The season takes its start's year as its name for good, and the dialog's title names none.
        {...(start === null ? {} : { description: COPY.shared.saisonName(start.slice(0, 4)) })}
        defaultValue={next.start}
        onChange={setStart}
      />
      <DateField
        label={WORDS.end}
        name="end_date"
        defaultValue={next.end}
        // A span ending before it begins is refused here, before the write sees it.
        {...(start === null ? {} : { minValue: start })}
      />
    </FieldRows>
  );
}
