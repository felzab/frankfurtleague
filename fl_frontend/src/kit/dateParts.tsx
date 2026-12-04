"use client";

import { DateInput, DateSegment } from "react-aria-components/DateField";

import { useFieldWait } from "./FieldParts";
import { dateSegment, fieldFrame } from "./fieldStyles";

/** The segments of a date or a time: a time's field itself, and in a date's group beside its calendar button. */
export function Segments({ isField }: { isField: boolean }) {
  return (
    <DateInput
      inert={useFieldWait()}
      data-kit-focus={isField ? "field" : ""}
      data-kit-short={isField || undefined}
      className={
        isField
          ? fieldFrame({ width: "short", holds: 5, inset: "full", layout: "group", figures: true })
          : "flex h-full min-w-0 flex-1 items-center"
      }>
      {(segment) => (
        <DateSegment
          data-kit-focus="item"
          segment={segment}
          className={dateSegment()}
        />
      )}
    </DateInput>
  );
}
