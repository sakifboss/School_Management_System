import { useQuery } from '@tanstack/react-query'
import { getRouteApi, Link } from '@tanstack/react-router'
import { BarChart3 } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { EmptyState } from '@/components/common/empty-state'
import { ErrorState } from '@/components/common/error-state'
import { SelectField } from '@/components/common/select-field'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { classesQuery } from '@/features/academics/api'
import { formatDate, todayInDhaka } from '@/lib/format/dates'
import { localizeDigits } from '@/lib/format/numerals'
import { formatPercent } from '@/lib/format/percent'

import { dailyReportQuery, type AttendanceCounts } from '../api'
import { useAttendanceError } from '../errors'
import { DateField } from './section-date-filters'

const route = getRouteApi('/_app/attendance/daily')

/** One day across sections: who is marked, and the API's percentages. */
export function DailyReportPage() {
  const { t, i18n } = useTranslation()
  const n = (v: number) => localizeDigits(v, i18n.language)
  const search = route.useSearch()
  const navigate = route.useNavigate()
  const today = todayInDhaka()
  const date = search.date && search.date <= today ? search.date : today
  const classes = useQuery(classesQuery)
  const report = useQuery(dailyReportQuery({ date, class_id: search.class_id }))
  const errs = useAttendanceError()

  const counts = (c: AttendanceCounts) => [
    <TableCell key="p" className="text-right tabular-nums">
      {n(c.present)}
    </TableCell>,
    <TableCell key="a" className="text-right tabular-nums">
      {n(c.absent)}
    </TableCell>,
    <TableCell key="l" className="text-right tabular-nums">
      {n(c.late)}
    </TableCell>,
    <TableCell key="v" className="text-right tabular-nums">
      {n(c.leave)}
    </TableCell>,
  ]

  return (
    <>
      <div className="grid gap-3 sm:grid-cols-3">
        <DateField
          value={date}
          max={today}
          onChange={(d) => void navigate({ to: '.', search: { ...search, date: d } })}
        />
        <SelectField
          label={t('attendance.filters.class')}
          value={search.class_id ?? ''}
          placeholder={t('attendance.filters.allClasses')}
          options={(classes.data ?? []).map((c) => ({ value: c.id, label: c.name }))}
          onChange={(e) => void navigate({ to: '.', search: { ...search, class_id: e.target.value || undefined } })}
        />
      </div>

      {report.error ? (
        <ErrorState description={errs.message(report.error)} onRetry={() => void report.refetch()} />
      ) : report.isPending ? (
        <Skeleton className="h-60 w-full rounded-lg" aria-busy="true" />
      ) : report.data.data.length === 0 ? (
        <EmptyState
          icon={BarChart3}
          title={t('attendance.daily.emptyTitle')}
          description={t('attendance.daily.empty')}
        />
      ) : (
        <div className="rounded-lg border" aria-busy={report.isPlaceholderData || undefined}>
          <Table aria-label={t('attendance.daily.table', { date: formatDate(date, i18n.language) })}>
            <TableHeader>
              <TableRow>
                <TableHead>{t('attendance.daily.section')}</TableHead>
                <TableHead className="text-right">{t('attendance.daily.enrolled')}</TableHead>
                <TableHead className="text-right">{t('attendance.status.present')}</TableHead>
                <TableHead className="text-right">{t('attendance.status.absent')}</TableHead>
                <TableHead className="text-right">{t('attendance.status.late')}</TableHead>
                <TableHead className="text-right">{t('attendance.status.leave')}</TableHead>
                <TableHead className="text-right">{t('attendance.daily.unmarked')}</TableHead>
                <TableHead className="text-right">{t('attendance.daily.percentage')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {report.data.data.map((row) => (
                <TableRow key={row.section_id}>
                  <TableCell>
                    <Link
                      to="/attendance"
                      search={{ section_id: row.section_id, date }}
                      className="font-medium underline-offset-4 hover:underline"
                    >
                      {row.class_name} · {row.section_name}
                    </Link>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{n(row.enrolled)}</TableCell>
                  {counts(row)}
                  <TableCell className="text-right tabular-nums">
                    {row.unmarked > 0 ? (
                      <span className="font-medium text-amber-700 dark:text-amber-300">{n(row.unmarked)}</span>
                    ) : (
                      n(0)
                    )}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatPercent(row.percentage, i18n.language)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
            <TableFooter>
              <TableRow>
                <TableCell className="font-medium">{t('attendance.daily.total')}</TableCell>
                <TableCell />
                {counts(report.data.total)}
                <TableCell />
                <TableCell className="text-right font-medium tabular-nums">
                  {formatPercent(report.data.total.percentage, i18n.language)}
                </TableCell>
              </TableRow>
            </TableFooter>
          </Table>
        </div>
      )}
    </>
  )
}
