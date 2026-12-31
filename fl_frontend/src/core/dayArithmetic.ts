import { parseDate, parseTime, toCalendarDateTime, toZoned } from "@internationalized/date";

import { TIME_ZONE } from "./format";

import type { CalendarDay, TimeOfDay } from "./format";

// Arithmetic on calendar days, which only the pages counting days load: the formatting module, which the catalogue
// imports and so every route loads, holds none of it.

/**
 * The day `years` after `day`, on the Gregorian calendar of `@internationalized/date`: the same month and day, or the
 * month's last day where that year holds no such day, so 29 February moves to 28 February.
 */
export const yearsLater = (day: CalendarDay, years: number): CalendarDay => parseDate(day).add({ years }).toString() as CalendarDay;

/**
 * The latest birthdate `years` old on `today`, the month's last day where that year lacks the day, so a person born on
 * 29 February is a year older from 1 March, as the backend's `whole_years_between` counts.
 */
export const bornBy = (today: CalendarDay, years: number): CalendarDay => yearsLater(today, -years);

export const dayBefore = (day: CalendarDay): CalendarDay => parseDate(day).subtract({ days: 1 }).toString() as CalendarDay;

export const dayAfter = (day: CalendarDay): CalendarDay => parseDate(day).add({ days: 1 }).toString() as CalendarDay;

/** The earliest birthdate at most `years` old on `today`: the day after the latest that is a year older. */
export const bornAfter = (today: CalendarDay, years: number): CalendarDay =>
  parseDate(bornBy(today, years + 1))
    .add({ days: 1 })
    .toString() as CalendarDay;

/** A match's kick-off on the league's clock, from its stored day and time. */
export const kickOffOf = (day: CalendarDay, time: TimeOfDay) => toZoned(toCalendarDateTime(parseDate(day), parseTime(time)), TIME_ZONE);
