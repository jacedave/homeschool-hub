import { addDays, daysBetween, weekdayIndex } from "./dates";
import type { Countdown } from "./types";

/** US holidays are worked out from rules (e.g. "4th Thursday of November"), so they never go out of date. */

const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;

/** The nth (1-based) given weekday (0 = Sunday) of a month. */
function nthWeekday(year: number, month: number, weekday: number, n: number): string {
  const first = ymd(year, month, 1);
  const offset = (weekday - weekdayIndex(first) + 7) % 7;
  return addDays(first, offset + (n - 1) * 7);
}

/** The last given weekday of a month. */
function lastWeekday(year: number, month: number, weekday: number): string {
  const next = month === 12 ? ymd(year + 1, 1, 1) : ymd(year, month + 1, 1);
  const lastDay = addDays(next, -1);
  return addDays(lastDay, -((weekdayIndex(lastDay) - weekday + 7) % 7));
}

/** Easter Sunday (the standard Meeus/Jones/Butcher calculation). */
function easter(year: number): string {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return ymd(year, month, day);
}

export interface Holiday {
  name: string;
  icon: string;
  date: string;
}

export function holidaysForYear(year: number): Holiday[] {
  return [
    { name: "New Year's Day", icon: "🎆", date: ymd(year, 1, 1) },
    { name: "Valentine's Day", icon: "💝", date: ymd(year, 2, 14) },
    { name: "Easter", icon: "🐣", date: easter(year) },
    { name: "Mother's Day", icon: "💐", date: nthWeekday(year, 5, 0, 2) },
    { name: "Memorial Day", icon: "🇺🇸", date: lastWeekday(year, 5, 1) },
    { name: "Father's Day", icon: "👔", date: nthWeekday(year, 6, 0, 3) },
    { name: "Independence Day", icon: "🎇", date: ymd(year, 7, 4) },
    { name: "Labor Day", icon: "🛠️", date: nthWeekday(year, 9, 1, 1) },
    { name: "Halloween", icon: "🎃", date: ymd(year, 10, 31) },
    { name: "Thanksgiving", icon: "🦃", date: nthWeekday(year, 11, 4, 4) },
    { name: "Christmas", icon: "🎄", date: ymd(year, 12, 25) },
  ];
}

/** The next `count` holidays on or after `today`. */
export function nextHolidays(today: string, count: number): Holiday[] {
  const year = Number(today.slice(0, 4));
  return [...holidaysForYear(year), ...holidaysForYear(year + 1)]
    .filter((h) => h.date >= today)
    .sort((a, b) => (a.date < b.date ? -1 : 1))
    .slice(0, count);
}

/** The next time a date happens, on or after `today`. Yearly dates (birthdays) repeat; others only count if still ahead. */
export function nextOccurrence(date: string, yearly: boolean, today: string): string | null {
  if (!yearly) return date >= today ? date : null;
  const year = Number(today.slice(0, 4));
  const month = Number(date.slice(5, 7));
  const day = Number(date.slice(8, 10));
  for (const y of [year, year + 1]) {
    // A Feb 29 birthday is marked on Feb 28 in years without a leap day.
    const isLeap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
    const candidate = ymd(y, month, month === 2 && day === 29 && !isLeap ? 28 : day);
    if (candidate >= today) return candidate;
  }
  return null;
}

export interface CountdownItem {
  key: string;
  name: string;
  icon: string;
  /** The date it next happens. */
  date: string;
  days: number;
  /** Set for items the family added, so they can be edited. */
  custom?: Countdown;
}

/** The family's own dates plus the next few holidays, soonest first. */
export function buildCountdowns(custom: Countdown[], today: string, holidayCount = 3): CountdownItem[] {
  const items: CountdownItem[] = [];
  for (const c of custom) {
    const next = nextOccurrence(c.date, c.yearly, today);
    if (next) items.push({ key: c.id, name: c.name, icon: c.icon, date: next, days: daysBetween(today, next), custom: c });
  }
  for (const h of nextHolidays(today, holidayCount)) {
    items.push({ key: `holiday-${h.date}`, name: h.name, icon: h.icon, date: h.date, days: daysBetween(today, h.date) });
  }
  return items.sort((a, b) => a.days - b.days);
}
