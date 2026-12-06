import { TZDate } from '@date-fns/tz'
import { format } from 'date-fns'
import { bn, enGB } from 'date-fns/locale'

import { localizeDigits } from './numerals'

/** The school's timezone (Bangladesh has no DST). */
export const DHAKA = 'Asia/Dhaka'

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/

function localeFor(lang: string) {
  return lang === 'bn' ? bn : enGB
}

/**
 * The API sends two kinds of time:
 *  - calendar dates "2026-03-15" (attendance day, due date): shown as-is,
 *    never shifted by a timezone;
 *  - instants "2026-03-15T05:00:00Z" (paid_at, created_at): shown in Dhaka
 *    time, whatever timezone the browser is in.
 */
function toDhaka(value: string | Date): Date {
  if (typeof value === 'string') {
    const m = DATE_ONLY.exec(value)
    if (m) return new TZDate(Number(m[1]), Number(m[2]) - 1, Number(m[3]), DHAKA)
  }
  return new TZDate(typeof value === 'string' ? new Date(value) : value, DHAKA)
}

/** "15 Mar 2026" / "১৫ মার্চ ২০২৬". */
export function formatDate(value: string | Date, lang: string): string {
  return localizeDigits(format(toDhaka(value), 'd MMM yyyy', { locale: localeFor(lang) }), lang)
}

/** "15 Mar 2026, 11:00 am" / "১৫ মার্চ ২০২৬, ১১:০০ AM" (Dhaka time). */
export function formatDateTime(value: string | Date, lang: string): string {
  return localizeDigits(format(toDhaka(value), 'd MMM yyyy, h:mm a', { locale: localeFor(lang) }), lang)
}

/** "Sunday, 15 Mar" / "রবিবার, ১৫ মার্চ" for a calendar date (e.g. the next class day). */
export function formatDayDate(value: string | Date, lang: string): string {
  return localizeDigits(format(toDhaka(value), 'EEEE, d MMM', { locale: localeFor(lang) }), lang)
}

/** "March 2026" / "মার্চ ২০২৬" for a "2026-03" month or a date. */
export function formatMonth(value: string | Date, lang: string): string {
  const v = typeof value === 'string' && /^\d{4}-\d{2}$/.test(value) ? `${value}-01` : value
  return localizeDigits(format(toDhaka(v), 'LLLL yyyy', { locale: localeFor(lang) }), lang)
}

/** Today's calendar date in Dhaka as "YYYY-MM-DD" (what date params expect). */
export function todayInDhaka(now: Date = new Date()): string {
  return format(new TZDate(now, DHAKA), 'yyyy-MM-dd')
}

/**
 * A <input type="datetime-local"> value ("2026-03-20T09:00") read as Dhaka
 * wall time, as the API's instant "2026-03-20T09:00:00+06:00". Bangladesh is
 * always UTC+6 (no DST), so the offset is fixed; the browser's own timezone
 * plays no part. "" -> null.
 */
export function fromDhakaInput(local: string): string | null {
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(local) ? `${local}:00+06:00` : null
}

/** An API instant as a datetime-local value in Dhaka time: "2026-03-20T03:00:00Z" -> "2026-03-20T09:00". */
export function toDhakaInput(iso: string | null | undefined): string {
  return iso ? format(new TZDate(new Date(iso), DHAKA), "yyyy-MM-dd'T'HH:mm") : ''
}
