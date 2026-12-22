import { londonDayKey, londonTime, londonToInstant, TIME_PATTERN } from "@/lib/dates";
import type { DayKey } from "@/lib/dates";

export interface DateTimeValue {
  day?: DayKey;
  time: string;
}

/** The date and time now, in London: what a box starts at when something is recorded as it happens. */
export function nowValue(now: Date = new Date()): DateTimeValue {
  return dateTimeFrom(now);
}

export function dateTimeFrom(instant: Date | undefined): DateTimeValue {
  return instant ? { day: londonDayKey(instant), time: londonTime(instant) } : { day: undefined, time: "" };
}

export function dateTimeToInstant(value: DateTimeValue): Date | undefined {
  if (!value.day || !TIME_PATTERN.test(value.time.trim())) return undefined;
  return londonToInstant(value.day, value.time.trim());
}

export function dateTimeProblem(
  value: DateTimeValue,
  needed: boolean,
  options?: { past?: boolean; now?: Date },
): string | undefined {
  const empty = !value.day && value.time.trim() === "";
  if (empty) return needed ? "Enter the date and time." : undefined;
  if (!value.day) return "Choose the date.";
  if (!TIME_PATTERN.test(value.time.trim())) return "Enter the time as hh:mm, 24-hour.";
  if (options?.past) {
    // Something that has happened can't be later than now (a minute's grace for the clock).
    const instant = londonToInstant(value.day, value.time.trim());
    const now = options.now ?? new Date();
    if (instant && instant.getTime() > now.getTime() + 60_000) return "That's later than now. Enter when it happened.";
  }
  return undefined;
}

