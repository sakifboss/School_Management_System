import { useQuery } from '@tanstack/react-query'
import { getRouteApi } from '@tanstack/react-router'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { ErrorState } from '@/components/common/error-state'
import { PageHeader } from '@/components/common/page-header'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import type { Status } from '@/features/attendance/register'
import { STATUS_STYLE } from '@/features/attendance/status-style'
import { monthGrid, monthOf, shiftMonth, WEEKDAYS } from '@/features/events/calendar'
import { formatDate, formatMonth, todayInDhaka } from '@/lib/format/dates'
import { localizeDigits } from '@/lib/format/numerals'
import { cn } from '@/lib/utils'

import { childAttendanceQuery, parentMeQuery, pickChild, type ChildAttendance, type ParentChild } from '../api'
import { ChildSwitcher, EnrollmentLine, NoChildren, NotEnrolled, SummaryCard } from './parent-bits'

const route = getRouteApi('/_portal/portal/attendance')

// Weekday names from a known week: 2026-03-07 is a Saturday.
const weekdayDate = (wd: number) => `2026-03-${String(7 + ((wd - 6 + 7) % 7)).padStart(2, '0')}`

/** /portal/attendance?student=&month=: one child's register, a month at a time. */
export function ChildAttendancePage() {
  const { t } = useTranslation()
  const search = route.useSearch()
  const navigate = route.useNavigate()
  const me = useQuery(parentMeQuery)
  const child = me.data ? pickChild(me.data.children, search.student) : undefined
  return (
    <>
      <PageHeader title={t('nav.attendance')} description={t('parent.attendance.hint')} />
      {me.error ? (
        <ErrorState onRetry={() => void me.refetch()} />
      ) : me.isPending ? (
        <Skeleton className="h-72 w-full rounded-lg" aria-busy="true" />
      ) : !child ? (
        <NoChildren />
      ) : (
        <>
          <ChildSwitcher
            kids={me.data.children}
            selectedId={child.id}
            onSelect={(id) => void navigate({ search: (s) => ({ ...s, student: id }) })}
          />
          <Month
            child={child}
            month={search.month}
            onMonth={(m) => void navigate({ search: (s) => ({ ...s, month: m }) })}
          />
        </>
      )}
    </>
  )
}

function Month({ child, month, onMonth }: { child: ParentChild; month?: string; onMonth: (m: string) => void }) {
  const { t, i18n } = useTranslation()
  const lang = i18n.language
  const q = useQuery(childAttendanceQuery(child.id, month))
  const shown = month ?? q.data?.month ?? monthOf(todayInDhaka())
  const thisMonth = monthOf(todayInDhaka())
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="font-medium">{child.full_name}</h2>
          <EnrollmentLine enrollment={child.enrollment} />
        </div>
        <div className="flex items-center gap-1">
          <Button
            variant="outline"
            size="icon"
            aria-label={t('parent.attendance.prev')}
            onClick={() => onMonth(shiftMonth(shown, -1))}
          >
            <ChevronLeft className="size-4" />
          </Button>
          <span className="min-w-32 text-center text-sm font-medium" aria-live="polite">
            {formatMonth(shown, lang)}
          </span>
          <Button
            variant="outline"
            size="icon"
            aria-label={t('parent.attendance.next')}
            disabled={shown >= thisMonth}
            onClick={() => onMonth(shiftMonth(shown, 1))}
          >
            <ChevronRight className="size-4" />
          </Button>
        </div>
      </div>
      {q.error ? (
        <ErrorState onRetry={() => void q.refetch()} />
      ) : q.isPending ? (
        <Skeleton className="h-64 w-full rounded-lg" aria-busy="true" />
      ) : q.data === null ? (
        <NotEnrolled name={child.full_name} />
      ) : (
        <MonthView a={q.data} />
      )}
    </div>
  )
}

function MonthView({ a }: { a: ChildAttendance }) {
  const { t, i18n } = useTranslation()
  const lang = i18n.language
  const byDate = new Map(a.days.map((d) => [d.date, d]))
  const today = todayInDhaka()
  return (
    <>
      <div className="grid gap-4 md:grid-cols-2">
        <SummaryCard
          title={t('parent.attendance.monthOf', { month: formatMonth(a.month, lang) })}
          summary={a.summary}
          footer={
            a.summary.from ? (
              <p className="text-xs text-muted-foreground">
                {t('parent.attendance.range', {
                  from: formatDate(a.summary.from, lang),
                  to: formatDate(a.summary.to!, lang),
                })}
              </p>
            ) : (
              <p className="text-xs text-muted-foreground">{t('parent.attendance.nothingYet')}</p>
            )
          }
        />
        <SummaryCard
          title={t('parent.attendance.yearOf', { year: localizeDigits(a.academic_year_name, lang) })}
          summary={a.year}
        />
      </div>

      <div className="overflow-x-auto rounded-lg border">
        <table className="w-full table-fixed border-collapse text-sm" aria-label={t('parent.attendance.calendar')}>
          <thead>
            <tr>
              {WEEKDAYS.map((wd) => (
                <th key={wd} scope="col" className="px-1 py-1.5 text-xs font-medium text-muted-foreground">
                  {new Intl.DateTimeFormat(lang === 'bn' ? 'bn-BD' : 'en-GB', {
                    weekday: 'short',
                    timeZone: 'UTC',
                  }).format(new Date(`${weekdayDate(wd)}T00:00:00Z`))}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {monthGrid(a.month).map((week) => (
              <tr key={week[0]?.date}>
                {week.map((day) => {
                  const rec = day.inMonth ? byDate.get(day.date) : undefined
                  const label = rec
                    ? `${formatDate(day.date, lang)}: ${t(`attendance.status.${rec.status as Status}`)}`
                    : formatDate(day.date, lang)
                  return (
                    <td key={day.date} className="h-14 border-t p-0.5 align-top">
                      {day.inMonth && (
                        <div
                          className={cn(
                            'flex h-full flex-col items-center justify-center rounded-md border text-xs',
                            rec ? STATUS_STYLE[rec.status as Status] : 'border-transparent text-muted-foreground',
                            day.date === today && 'ring-2 ring-primary',
                          )}
                          title={rec?.remarks || undefined}
                          aria-label={label}
                        >
                          <span className="tabular-nums">{localizeDigits(Number(day.date.slice(8)), lang)}</span>
                          {rec && (
                            <span className="hidden font-medium sm:block">
                              {t(`attendance.status.${rec.status as Status}`)}
                            </span>
                          )}
                        </div>
                      )}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <section className="space-y-2" aria-label={t('parent.attendance.days')}>
        <h3 className="font-medium">{t('parent.attendance.days')}</h3>
        {a.days.length === 0 ? (
          <p className="rounded-lg border p-4 text-sm text-muted-foreground">{t('parent.attendance.noDays')}</p>
        ) : (
          <ul className="divide-y rounded-lg border">
            {a.days.map((d) => (
              <li key={d.date} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-sm">
                <span>{formatDate(d.date, lang)}</span>
                <span className="flex items-center gap-2">
                  {d.remarks && <span className="text-xs text-muted-foreground">{d.remarks}</span>}
                  <span
                    className={cn(
                      'rounded-md border px-2 py-0.5 text-xs font-medium',
                      STATUS_STYLE[d.status as Status],
                    )}
                  >
                    {t(`attendance.status.${d.status as Status}`)}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  )
}
