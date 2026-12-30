"use client";

import { useContext, useEffect, useEffectEvent } from "react";

import { parseDate } from "@internationalized/date";
import {
  Button as AriaButton,
  Calendar,
  CalendarCell,
  CalendarGrid,
  CalendarGridBody,
  CalendarGridHeader,
  CalendarHeaderCell,
  DatePicker,
  DatePickerStateContext,
  Group,
  Popover,
} from "react-aria-components/DatePicker";
import { Dialog } from "react-aria-components/Dialog";
import { Heading } from "react-aria-components/Heading";

import { FieldLabel, MessageLine, useFieldLock } from "./FieldParts";
import { calendarCell, calendarHead, fieldButton, fieldFrame, fieldRoot, monthArrow } from "./fieldStyles";
import { useBoxRule } from "./HeldForm";
import { Icon } from "./Icon";
import { menuPopover } from "./menuStyles";
import { Segments } from "./Segments";

import type { Copy, Words } from "@/core/copy";
import type { CalendarDay } from "@/core/format";
import type { CalendarDate } from "@internationalized/date";

const toDay = (date: CalendarDate | null): CalendarDay | null =>
  // `CalendarDate` writes itself as `YYYY-MM-DD`, the stored form `CalendarDay` names.
  date === null ? null : (date.toString() as CalendarDay);

const fromDay = (day: CalendarDay | null | undefined): CalendarDate | null | undefined =>
  day === null || day === undefined ? day : parseDate(day);

function MonthCalendar() {
  return (
    <Calendar
      data-kit-focus
      className="flex flex-col gap-2">
      <div className="flex items-center justify-between">
        <AriaButton
          data-kit-focus="ring"
          slot="previous"
          className={monthArrow()}>
          <Icon
            glyph="back"
            size={16}
          />
        </AriaButton>
        <Heading className="text-sm font-semibold" />
        <AriaButton
          data-kit-focus="ring"
          slot="next"
          className={monthArrow()}>
          <Icon
            glyph="forward"
            size={16}
          />
        </AriaButton>
      </div>
      <CalendarGrid data-kit-focus>
        <CalendarGridHeader>{(day) => <CalendarHeaderCell className={calendarHead()}>{day}</CalendarHeaderCell>}</CalendarGridHeader>
        <CalendarGridBody>
          {(date) => (
            <CalendarCell
              data-kit-focus="option"
              date={date}
              className={calendarCell()}
            />
          )}
        </CalendarGridBody>
      </CalendarGrid>
    </Calendar>
  );
}

/**
 * Judges a date again when a bound another box sets moves while the date shows that bound's mark, since React Aria
 * judges a box only on its own commit or the form's press.
 */
function BoundMark({ minValue, maxValue }: { minValue: CalendarDay | undefined; maxValue: CalendarDay | undefined }) {
  const state = useContext(DatePickerStateContext);
  const judge = useEffectEvent(() => {
    const shown = state?.displayValidation.validationDetails;
    if (shown?.rangeUnderflow === true || shown?.rangeOverflow === true) state?.commitValidation();
  });
  useEffect(() => judge(), [minValue, maxValue]);
  return null;
}

/** A date in German order, its value the stored `YYYY-MM-DD` day, so that no page handles a date library's objects. */
export function DateField({
  label,
  description,
  consequence,
  isLocked = false,
  name,
  value,
  defaultValue,
  onChange,
  minValue,
  maxValue,
  tooLate,
  hasCalendar = true,
}: {
  label: Words;
  /** The line under the field when nothing is wrong: what to type, where the label alone does not say it. */
  description?: Copy;
  consequence?: Copy;
  /** Held fixed by its record: read-only, its label marked with the lock. */
  isLocked?: boolean;
  name?: string;
  value?: CalendarDay | null;
  defaultValue?: CalendarDay | null;
  onChange?: (day: CalendarDay | null) => void;
  /** The earliest day the field takes: the calendar offers none before it, and an earlier one reads „Frühestens …“. */
  minValue?: CalendarDay;
  /** The latest day the field takes: the calendar offers none after it, and a later one reads „Spätestens …“. */
  maxValue?: CalendarDay;
  /** What a day past `maxValue` reads in place of „Spätestens …“, where that bound stands for a state the catalogue words. */
  tooLate?: Copy;
  /** None for a birthdate, which lies years of the calendar's months away and is typed. */
  hasCalendar?: boolean;
}) {
  const lock = useFieldLock(isLocked, useBoxRule(name).required);
  return (
    <DatePicker<CalendarDate>
      className={fieldRoot()}
      name={name}
      value={fromDay(value)}
      defaultValue={fromDay(defaultValue)}
      onChange={onChange && ((date) => onChange(toDay(date)))}
      minValue={fromDay(minValue)}
      maxValue={fromDay(maxValue)}
      validate={(date) => (tooLate !== undefined && maxValue !== undefined && date.compare(parseDate(maxValue)) > 0 ? tooLate : null)}
      // The day and the month keep their leading zero, „03.04.2027“, as the site prints a date.
      shouldForceLeadingZeros
      isRequired={lock.isRequired}
      isReadOnly={lock.isReadOnly}>
      <FieldLabel
        label={label}
        isRequired={lock.isRequired}
        isLocked={lock.isMarked}
      />
      {/* One field rings as a whole, its calendar button included. */}
      <Group
        data-kit-focus="field"
        data-kit-short
        className={fieldFrame({
          width: "short",
          layout: "group",
          figures: true,
          ...(hasCalendar ? { holds: "calendar", inset: "start" } : { holds: 10, inset: "full" }),
        })}>
        <Segments isField={false} />
        {hasCalendar && (
          <AriaButton
            data-kit-focus
            className={fieldButton()}>
            <Icon
              glyph="calendar"
              size={16}
            />
          </AriaButton>
        )}
      </Group>
      <MessageLine
        description={description}
        consequence={consequence}
        constraints={{ earliest: minValue, latest: maxValue }}
      />
      <BoundMark
        minValue={minValue}
        maxValue={maxValue}
      />
      {hasCalendar && (
        <Popover
          data-kit-focus
          offset={4}
          className={menuPopover({ fit: "content" })}>
          {/* The picker names its dialog by the field, a name the popover alone would not carry. */}
          <Dialog data-kit-focus>
            <MonthCalendar />
          </Dialog>
        </Popover>
      )}
    </DatePicker>
  );
}
