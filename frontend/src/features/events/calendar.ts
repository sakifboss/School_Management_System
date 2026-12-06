import type { EventCategory, SchoolEvent } from './api'

/**
 * Month-grid helpers. They work on plain "YYYY-MM-DD" strings and UTC dates,
 * so the browser's timezone never shifts a day: a calendar date is the same
 * date everywhere (the API's dates are Dhaka calendar days).
 */

export const CATEGORIES = ['holiday', 'exam', 'meeting', 'sports', 'cultural', 'academic', 'other'] as const

/** Chip colours per category (light and dark). */
export const CATEGORY_STYLE: Record<EventCategory, string> = {
  holiday: 'bg-red-100 text-red-900 border-red-200 dark:bg-red-950 dark:text-red-100 dark:border-red-900',
  exam: 'bg-amber-100 text-amber-900 border-amber-200 dark:bg-amber-950 dark:text-amber-100 dark:border-amber-900',
  meeting: 'bg-sky-100 text-sky-900 border-sky-200 dark:bg-sky-950 dark:text-sky-100 dark:border-sky-900',
  sports:
    'bg-emerald-100 text-emerald-900 border-emerald-200 dark:bg-emerald-950 dark:text-emerald-100 dark:border-emerald-900',
  cultural:
    'bg-fuchsia-100 text-fuchsia-900 border-fuchsia-200 dark:bg-fuchsia-950 dark:text-fuchsia-100 dark:border-fuchsia-900',
  academic:
    'bg-indigo-100 text-indigo-900 border-indigo-200 dark:bg-indigo-950 dark:text-indigo-100 dark:border-indigo-900',
  other: 'bg-muted text-foreground border-border',
}

/** Weeks start on Saturday, as on Bangladeshi wall calendars. 0 = Sunday ... 6 = Saturday. */
export const WEEK_START = 6
/** Weekday numbers in grid order: Sat, Sun, Mon, ... Fri. */
export const WEEKDAYS = [6, 0, 1, 2, 3, 4, 5] as const

const MONTH = /^(\d{4})-(\d{2})$/

function utc(y: number, m: number, d: number) {
  return new Date(Date.UTC(y, m, d))
}

/** "2026-03-07" for a UTC date. */
export function iso(d: Date): string {
  return d.toISOString().slice(0, 10)
}

/** "2026-03" for a "2026-03-15" date. */
export function monthOf(date: string): string {
  return date.slice(0, 7)
}

/** The month n months after "2026-03" (n may be negative). */
export function shiftMonth(month: string, n: number): string {
  const m = MONTH.exec(month)
  if (!m) return month
  return iso(utc(Number(m[1]), Number(m[2]) - 1 + n, 1)).slice(0, 7)
}

export type Day = { date: string; inMonth: boolean }

/**
 * The weeks shown for a month: whole Saturday-to-Friday weeks covering the
 * 1st to the last day, with the neighbouring months' days marked inMonth=false.
 */
export function monthGrid(month: string): Day[][] {
  const m = MONTH.exec(month)
  if (!m) return []
  const y = Number(m[1])
  const mo = Number(m[2]) - 1
  const first = utc(y, mo, 1)
  const last = utc(y, mo + 1, 0)
  const start = utc(y, mo, 1 - ((first.getUTCDay() - WEEK_START + 7) % 7))
  const weeks: Day[][] = []
  for (let d = start; d <= last || weeks.at(-1)?.length !== 7;) {
    if (!weeks.length || weeks.at(-1)!.length === 7) weeks.push([])
    weeks.at(-1)!.push({ date: iso(d), inMonth: d.getUTCMonth() === mo })
    d = utc(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1)
  }
  return weeks
}

/** The first and last day the grid shows: the range to ask the API for. */
export function gridRange(month: string): { from: string; to: string } {
  const weeks = monthGrid(month)
  return { from: weeks[0]?.[0]?.date ?? `${month}-01`, to: weeks.at(-1)?.at(-1)?.date ?? `${month}-28` }
}

/** The events running on a day (multi-day events show on each of their days). */
export function eventsOn(events: readonly SchoolEvent[], date: string): SchoolEvent[] {
  return events.filter((e) => e.start_date <= date && e.end_date >= date)
}

/** The events of the month itself (not the neighbouring days), for the agenda list. */
export function eventsInMonth(events: readonly SchoolEvent[], month: string): SchoolEvent[] {
  const from = `${month}-01`
  const to = `${month}-31` // string compare: any day of the month is <= "-31"
  return events.filter((e) => e.start_date <= to && e.end_date >= from)
}
