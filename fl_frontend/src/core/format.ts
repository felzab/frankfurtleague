import { SITE_LOCALE } from "./brand";

/** A calendar day as the API stores it, `YYYY-MM-DD`. */
export type CalendarDay = `${number}-${number}-${number}`;

/** A time of day as the API stores it, `HH:MM` or `HH:MM:SS`. */
export type TimeOfDay = `${number}:${number}` | `${number}:${number}:${number}`;

// A served day or time in the type the formats take: the backend's schema holds each to its stored format, which the
// generated client types as a plain string, so the one narrowing stands here and nowhere else.
export function dayOf(date: string): CalendarDay;
export function dayOf(date: string | null): CalendarDay | null;
export function dayOf(date: string | null): CalendarDay | null {
  return date as CalendarDay | null;
}

export function timeOf(time: string): TimeOfDay;
export function timeOf(time: string | null): TimeOfDay | null;
export function timeOf(time: string | null): TimeOfDay | null {
  return time as TimeOfDay | null;
}

/** One side's figure each, as a fixture and its shoot-out store them. */
export type Pair = { readonly team1: number; readonly team2: number };

// Every instant is shown on the league's clock: without a zone the runtime's decides, so a server in
// UTC and a browser elsewhere disagree about the day and the hour. The frontend's one spelling of it.
export const TIME_ZONE = "Europe/Berlin";

const DATE = new Intl.DateTimeFormat(SITE_LOCALE, { timeZone: TIME_ZONE, day: "2-digit", month: "2-digit", year: "numeric" });
const DATE_WITH_WEEKDAY = new Intl.DateTimeFormat(SITE_LOCALE, { timeZone: TIME_ZONE, weekday: "short", day: "2-digit", month: "2-digit" });
const DATE_WITH_WEEKDAY_AND_YEAR = new Intl.DateTimeFormat(SITE_LOCALE, {
  timeZone: TIME_ZONE,
  weekday: "short",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});
const YEAR = new Intl.DateTimeFormat(SITE_LOCALE, { timeZone: TIME_ZONE, year: "numeric" });
const DATE_LONG = new Intl.DateTimeFormat(SITE_LOCALE, { timeZone: TIME_ZONE, day: "numeric", month: "long", year: "numeric" });
const DATE_LONG_WITH_WEEKDAY = new Intl.DateTimeFormat(SITE_LOCALE, { timeZone: TIME_ZONE, dateStyle: "full" });
const INSTANT = new Intl.DateTimeFormat(SITE_LOCALE, { timeZone: TIME_ZONE, dateStyle: "long", timeStyle: "short" });
const INSTANT_SHORT = new Intl.DateTimeFormat(SITE_LOCALE, { timeZone: TIME_ZONE, dateStyle: "medium", timeStyle: "short" });
const DAY_WITH_WEEKDAY = new Intl.DateTimeFormat(SITE_LOCALE, { timeZone: TIME_ZONE, weekday: "short", day: "numeric", month: "long" });
const TIME = new Intl.DateTimeFormat(SITE_LOCALE, { timeZone: TIME_ZONE, hour: "2-digit", minute: "2-digit" });
// A stored time of day names no instant, so it is read in UTC, where no clock change can move it.
const TIME_SAVED = new Intl.DateTimeFormat(SITE_LOCALE, { timeZone: "UTC", hour: "2-digit", minute: "2-digit" });
// A stored day and time together, read in UTC as the time alone is, in the instant's own form.
const DAY_AND_TIME_SAVED = new Intl.DateTimeFormat(SITE_LOCALE, { timeZone: "UTC", dateStyle: "long", timeStyle: "short" });
const DAY_AND_TIME_SAVED_WITH_WEEKDAY = new Intl.DateTimeFormat(SITE_LOCALE, { timeZone: "UTC", dateStyle: "full", timeStyle: "short" });
const NUMBER = new Intl.NumberFormat(SITE_LOCALE);
const SIGNED = new Intl.NumberFormat(SITE_LOCALE, { signDisplay: "exceptZero" });
const EURO = new Intl.NumberFormat(SITE_LOCALE, { style: "currency", currency: "EUR" });
const LIST = new Intl.ListFormat(SITE_LOCALE, { type: "conjunction" });

// The ISO day's parts, which the Canadian English locale writes in that order.
const ISO_DAY = new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" });

/** The league's calendar day an instant falls on, as a stored `YYYY-MM-DD` day: the day the backend judges an age on. */
export const dayIn = (instant: Date): CalendarDay => ISO_DAY.format(instant) as CalendarDay;

function asInstant(day: CalendarDay | Date): Date {
  if (day instanceof Date) return day;
  const [year = 0, month = 1, dayOfMonth = 1] = day.split("-").map(Number);
  // Midday UTC is the same calendar day in Berlin in summer and in winter, so the zone cannot shift it.
  return new Date(Date.UTC(year, month - 1, dayOfMonth, 12));
}

/** „24.10.2026“: a date in a list, a table or a field message. */
export const formatDate = (day: CalendarDay | Date): string => DATE.format(asInstant(day));

/** „So., 14.03.“: a match's day in its row, whose season already names the year. */
export const formatDateWithWeekday = (day: CalendarDay | Date): string => DATE_WITH_WEEKDAY.format(asInstant(day));

/** „Fr., 06.11.2026“: one match's day on its own, in its pop-up, where no season names the year. */
export const formatDateWithWeekdayAndYear = (day: CalendarDay | Date): string => DATE_WITH_WEEKDAY_AND_YEAR.format(asInstant(day));

/** „2026“: a day's year on a line of its own, under the day as `formatDateWithWeekday` writes it on a match's page. */
export const formatYear = (day: CalendarDay): string => YEAR.format(asInstant(day));

/** „24. Oktober 2026“: a date inside a sentence or a mail. */
export const formatDateLong = (day: CalendarDay | Date): string => DATE_LONG.format(asInstant(day));

/** „Dienstag, 20. Oktober 2026“: a match's day in a mail's facts, where the weekday says whether it is a school day. */
export const formatDateLongWithWeekday = (day: CalendarDay): string => DATE_LONG_WITH_WEEKDAY.format(asInstant(day));

/** „15:30“: a stored time of day. */
export function formatTime(time: TimeOfDay): string {
  const [hour = 0, minute = 0] = time.split(":").map(Number);
  return TIME_SAVED.format(Date.UTC(1970, 0, 1, hour, minute));
}

/**
 * „24. Oktober 2026 um 15:30“: an instant a reader checks against their own day, in a page or a mail, to the
 * minute, since a link open 24 hours lapses mid-day.
 */
export const formatInstant = (instant: string | Date): string => INSTANT.format(new Date(instant));

/**
 * „07.11.2026, 18:04“: an instant in a list's narrow cell, where `formatInstant`'s words would not fit, the date and its
 * time one fact a line never parts: every space the locale writes between them is a no-break space, whichever the
 * runtime's ICU data writes.
 */
export function formatInstantShort(instant: string | Date): string {
  return INSTANT_SHORT.formatToParts(new Date(instant))
    .map((part) => (part.type === "literal" ? part.value.replace(/\s/gu, "\u00A0") : part.value))
    .join("");
}

/** „Sa., 10. April, 18:00“: an instant soon to come, whose weekday its reader plans by and whose year they know. */
export const formatInstantWithWeekday = (instant: Date): string => `${DAY_WITH_WEEKDAY.format(instant)}, ${TIME.format(instant)}`;

/** The league's wall clock, which names no instant, so no zone may move it. */
function savedMoment(day: CalendarDay, time: TimeOfDay): number {
  const [year = 0, month = 1, dayOfMonth = 1] = day.split("-").map(Number);
  const [hour = 0, minute = 0] = time.split(":").map(Number);
  return Date.UTC(year, month - 1, dayOfMonth, hour, minute);
}

/** „14. März 2027 um 15:30“: a fixture's stored day and time inside a sentence or a mail, worded as `formatInstant` words an instant. */
export const formatDayAndTime = (day: CalendarDay, time: TimeOfDay): string => DAY_AND_TIME_SAVED.format(savedMoment(day, time));

/** „Sonntag, 14. März 2027 um 15:30“: the same in a row of a moved match's mail, the weekday as `formatDateLongWithWeekday` gives it. */
export const formatDayAndTimeWithWeekday = (day: CalendarDay, time: TimeOfDay): string =>
  DAY_AND_TIME_SAVED_WITH_WEEKDAY.format(savedMoment(day, time));

/**
 * „01.09.2025 – 30.06.2026“, a range's dash; the locale drops what both ends share. The
 * runtime's ICU data decides the spaces around the dash, and a browser's may write others, so a span is formatted on
 * the server and handed to a client component as a string: formatted during a client component's server render, it
 * hydrates against different text.
 */
export const formatPeriod = (from: CalendarDay | Date, to: CalendarDay | Date): string => DATE.formatRange(asInstant(from), asInstant(to));

/** „1.234,5“. */
export const formatNumber = (number: number): string => NUMBER.format(number);

/**
 * „+3“, „0“, „−3“: a difference, its sign written wherever it is not level. The German locale writes a negative sign
 * as the hyphen-minus, which reads as a hyphen and is spoken as one („Bindestrich-Minus“ in CLDR's speech names), so
 * the sign is the minus sign, U+2212, the width of its plus in the table's figures.
 */
export const formatSigned = (number: number): string =>
  SIGNED.formatToParts(number)
    .map((part) => (part.type === "minusSign" ? "−" : part.value))
    .join("");

/** „3.“: a place or a position, a German ordinal being its figure and a full stop. */
export const formatOrdinal = (number: number): string => `${NUMBER.format(number)}.`;

/** „25,00 €“. */
export const formatEuro = (amount: number): string => EURO.format(amount);

/** „A, B und C“, with no comma before the last item; one item as itself, none as nothing. */
export const formatList = (entries: readonly string[]): string => LIST.format(entries);

/** The mark between a score's two figures, for a score drawn as two parts as much as one string. */
export const ERGEBNIS_SEPARATOR = ":";

/** „3:1“; after a shoot-out, each side's goals and shoot-out goals added, „n. E.“ placed beside it. */
export function formatErgebnis(tore: Pair, elfmeterschiessen?: Pair | null): string {
  const team1 = tore.team1 + (elfmeterschiessen?.team1 ?? 0);
  const team2 = tore.team2 + (elfmeterschiessen?.team2 ?? 0);
  return `${team1}${ERGEBNIS_SEPARATOR}${team2}`;
}
