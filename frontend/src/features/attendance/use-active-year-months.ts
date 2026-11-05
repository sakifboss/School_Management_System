import { useQuery } from '@tanstack/react-query'

import { yearsQuery } from '@/features/academics/api'
import { todayInDhaka } from '@/lib/format/dates'

import { monthsUpTo } from './months'

/** The active year's months so far (newest first); a native select works in every browser. */
export function useActiveYearMonths() {
  const years = useQuery(yearsQuery)
  const active = years.data?.find((y) => y.is_active)
  const today = todayInDhaka()
  const months = active ? monthsUpTo(active.start_date, active.end_date, today) : []
  // Outside the active year (e.g. before it starts) fall back to this month.
  return months.length > 0 ? months : [today.slice(0, 7)]
}
