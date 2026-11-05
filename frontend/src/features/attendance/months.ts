/**
 * Months ("YYYY-MM") of an academic year that have started by `today`,
 * newest first, for the month pickers. Dates are calendar strings, so no
 * timezone is involved.
 */
export function monthsUpTo(start: string, end: string, today: string): string[] {
  const last = (end < today ? end : today).slice(0, 7)
  const out: string[] = []
  let [y, m] = start.slice(0, 7).split('-').map(Number) as [number, number]
  for (let ym = `${y}-${String(m).padStart(2, '0')}`; ym <= last;) {
    out.push(ym)
    m++
    if (m > 12) {
      m = 1
      y++
    }
    ym = `${y}-${String(m).padStart(2, '0')}`
  }
  return out.reverse()
}

/** First and last day of a month, the last capped at `today` ("so far"). */
export function monthRange(month: string, today: string): { from: string; to: string } {
  const [y, m] = month.split('-').map(Number) as [number, number]
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate()
  const end = `${month}-${String(lastDay).padStart(2, '0')}`
  return { from: `${month}-01`, to: end < today ? end : today }
}

/** "YYYY-MM-DD" plus/minus days, as a calendar date (no timezone involved). */
export function shiftDate(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number)
  const t = new Date(Date.UTC(y!, m! - 1, d! + days))
  return t.toISOString().slice(0, 10)
}
