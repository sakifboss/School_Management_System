import { useQuery } from '@tanstack/react-query'
import { CalendarCheck } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { DateText } from '@/components/common/date-text'
import { EmptyState } from '@/components/common/empty-state'
import { ErrorState } from '@/components/common/error-state'
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { yearsQuery } from '@/features/academics/api'
import type { StudentProfile } from '@/features/students/api'
import { todayInDhaka } from '@/lib/format/dates'
import { localizeDigits } from '@/lib/format/numerals'
import { formatPercent } from '@/lib/format/percent'
import { cn } from '@/lib/utils'

import { studentAttendanceQuery } from '../api'
import { useAttendanceError } from '../errors'
import { monthRange } from '../months'
import { STATUSES, type Status } from '../register'
import { STATUS_STYLE } from '../status-style'
import { useActiveYearMonths } from '../use-active-year-months'
import { MonthField } from './month-field'

/** Student profile tab: one month of the current enrollment, with the API's totals. */
export function StudentAttendanceTab({ student }: { student: StudentProfile }) {
  const { t } = useTranslation()
  const years = useQuery(yearsQuery)
  const active = years.data?.find((y) => y.is_active)
  const enrollment =
    student.enrollments.find((e) => e.academic_year_id === active?.id) ??
    student.enrollments.find((e) => e.status === 'active')
  const months = useActiveYearMonths()
  const [month, setMonth] = useState<string | undefined>(undefined)
  const shown = month ?? months[0]!

  if (years.isPending) return <Skeleton className="h-40 w-full rounded-lg" aria-busy="true" />
  if (!enrollment)
    return (
      <EmptyState
        icon={CalendarCheck}
        title={t('attendance.profile.title')}
        description={t('attendance.profile.noEnrollment')}
      />
    )
  return (
    <section className="space-y-4">
      <div className="max-w-xs">
        <MonthField value={shown} months={months} onChange={setMonth} />
      </div>
      <MonthDays enrollmentId={enrollment.id} month={shown} />
    </section>
  )
}

function MonthDays({ enrollmentId, month }: { enrollmentId: string; month: string }) {
  const { t, i18n } = useTranslation()
  const n = (v: number) => localizeDigits(v, i18n.language)
  const { from, to } = monthRange(month, todayInDhaka())
  const q = useQuery(studentAttendanceQuery(enrollmentId, from, to))
  const errs = useAttendanceError()

  if (q.error) return <ErrorState description={errs.message(q.error)} onRetry={() => void q.refetch()} />
  if (q.isPending) return <Skeleton className="h-40 w-full rounded-lg" aria-busy="true" />

  const { summary, days } = q.data
  const sorted = [...days].sort((a, b) => b.date.localeCompare(a.date))
  return (
    <>
      <Card>
        <CardContent>
          <dl className="grid grid-cols-2 gap-4 sm:grid-cols-6">
            <div className="space-y-0.5">
              <dt className="text-xs text-muted-foreground">{t('attendance.daily.percentage')}</dt>
              <dd className="text-2xl font-semibold tabular-nums">
                {formatPercent(summary.percentage, i18n.language)}
              </dd>
            </div>
            <div className="space-y-0.5">
              <dt className="text-xs text-muted-foreground">{t('attendance.monthly.days')}</dt>
              <dd className="text-2xl font-semibold tabular-nums">{n(summary.marked)}</dd>
            </div>
            {STATUSES.map((s) => (
              <div key={s} className="space-y-0.5">
                <dt className="text-xs text-muted-foreground">{t(`attendance.status.${s}`)}</dt>
                <dd className="text-2xl font-semibold tabular-nums">{n(summary[s])}</dd>
              </div>
            ))}
          </dl>
        </CardContent>
      </Card>
      {sorted.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('attendance.profile.noDays')}</p>
      ) : (
        <div className="rounded-lg border">
          <Table aria-label={t('attendance.profile.title')}>
            <TableHeader>
              <TableRow>
                <TableHead>{t('attendance.filters.date')}</TableHead>
                <TableHead>{t('attendance.register.status')}</TableHead>
                <TableHead>{t('attendance.register.remarks')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {sorted.map((d) => (
                <TableRow key={d.date}>
                  <TableCell>
                    <DateText value={d.date} />
                  </TableCell>
                  <TableCell>
                    <span
                      className={cn(
                        'inline-flex rounded-md border px-2 py-0.5 text-xs font-medium',
                        STATUS_STYLE[d.status as Status],
                      )}
                    >
                      {t(`attendance.status.${d.status as Status}`)}
                    </span>
                  </TableCell>
                  <TableCell>
                    {d.remarks || <span className="text-muted-foreground">{t('common.none')}</span>}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </>
  )
}
