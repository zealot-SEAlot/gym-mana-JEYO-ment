// Calendar days in Manila and plan-length date math (plan: KTD7).
import { DateTime } from "luxon";

const MANILA = "Asia/Manila";
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export const PLAN_LENGTH_UNITS = ["day", "month"] as const;
export type PlanLengthUnit = (typeof PLAN_LENGTH_UNITS)[number];

/** The calendar day in Manila, written as YYYY-MM-DD, for a moment in time. */
export function manilaDate(instant: Date): string {
  // Luxon works in Manila time whatever time zone the PC itself is set to
  const day = DateTime.fromJSDate(instant, { zone: MANILA }).toISODate();
  if (day === null) {
    throw new Error(`Invalid date: ${String(instant)}`);
  }
  return day;
}

/** A Manila calendar day plus a plan length. A month that is too short ends on its last day. */
export function addPlanLength(date: string, length: number, unit: PlanLengthUnit): string {
  const start = DateTime.fromISO(date, { zone: MANILA });
  // The pattern rejects other formats; isValid rejects days that don't exist, like February 30
  if (!ISO_DATE.test(date) || !start.isValid) {
    throw new Error(`Invalid date: ${date}`);
  }
  if (!Number.isInteger(length) || length <= 0) {
    throw new Error(`Plan length must be a positive whole number, got ${length}`);
  }
  // Luxon's month addition ends on the last day of a shorter month: January 31 + 1 month = February 28
  const end = unit === "month" ? start.plus({ months: length }) : start.plus({ days: length });
  const day = end.toISODate();
  if (day === null) {
    throw new Error(`Invalid date: ${date}`);
  }
  return day;
}

// A Manila wall-clock time the way a date-and-time box gives it, like "2026-09-30T17:00"
const MANILA_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

/**
 * The moment a Manila wall-clock time names, like "2026-09-30T17:00" for 5:00 PM on September 30
 * in Manila, or null for text that isn't such a time. The paper log's times are Manila times, so
 * the gym PC reads them this way whatever time zone it or the phone is set to (R46, U13).
 */
export function fromManilaTime(text: string): Date | null {
  if (!MANILA_TIME.test(text)) {
    return null;
  }
  const moment = DateTime.fromISO(text, { zone: MANILA });
  return moment.isValid ? moment.toJSDate() : null;
}

/** The time of day on a Manila clock as HH:mm, like "21:00", for the closing-time prompt (R45). */
export function manilaTimeOfDay(instant: Date): string {
  return DateTime.fromJSDate(instant, { zone: MANILA }).toFormat("HH:mm");
}

/**
 * A Manila calendar day moved by whole days, back for a negative number: "2026-11-30" and -13
 * give "2026-11-17". The owner's insights count back from today with it (U15).
 */
export function addDays(date: string, days: number): string {
  const start = DateTime.fromISO(date, { zone: MANILA });
  if (!ISO_DATE.test(date) || !start.isValid || !Number.isInteger(days)) {
    throw new Error(`Invalid date or day count: ${date}, ${days}`);
  }
  return start.plus({ days }).toISODate();
}

/** How many days from one Manila calendar day to another: 0 for the same day, negative if earlier. */
export function daysBetween(from: string, to: string): number {
  const start = DateTime.fromISO(from, { zone: MANILA });
  const end = DateTime.fromISO(to, { zone: MANILA });
  if (!ISO_DATE.test(from) || !ISO_DATE.test(to) || !start.isValid || !end.isValid) {
    throw new Error(`Invalid date: ${from}, ${to}`);
  }
  // Manila has no daylight saving, so two midnights are always whole days apart
  return Math.round(end.diff(start, "days").days);
}
