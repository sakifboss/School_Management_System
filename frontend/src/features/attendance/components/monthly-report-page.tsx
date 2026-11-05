import { useQuery } from '@tanstack/react-query'
import { getRouteApi } from '@tanstack/react-router'
import { Download, Loader2, Users } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { EmptyState } from '@/components/common/empty-state'
import { ErrorState } from '@/components/common/error-state'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { defaultSection, useMySections } from '@/features/staff/my-sections'
import { formatMonth } from '@/lib/format/dates'
import { localizeDigits } from '@/lib/format/numerals'
import { formatPercent } from '@/lib/format/percent'

import { downloadMonthlyCsv, monthlyReportQuery } from '../api'
import { useAttendanceError } from '../errors'
import { useActiveYearMonths } from '../use-active-year-months'
import { MonthField } from './month-field'
import { SectionField } from './section-date-filters'

const route = getRouteApi('/_app/attendance/monthly')

/** Per-student totals for one section and month, with the API's CSV. */
export function MonthlyReportPage() {
  const { t } = useTranslation()
  const search = route.useSearch()
  const navigate = route.useNavigate()
  const sections = useMySections()
  const months = useActiveYearMonths()
  const sectionId = search.section_id ?? defaultSection(sections.choices)
  const month = search.month ?? months[0]!

  return (
    <>
      <div className="grid gap-3 sm:grid-cols-3">
        <SectionField
          choices={sections.choices}
          value={sectionId}
          onChange={(section_id) => void navigate({ to: '.', search: { ...search, section_id } })}
        />
        <MonthField
          value={month}
          months={months}
          onChange={(m) => void navigate({ to: '.', search: { ...search, month: m } })}
        />
      </div>
      {sections.error ? (
        <ErrorState onRetry={() => void sections.refetch()} />
      ) : sections.isPending ? (
        <Skeleton className="h-60 w-full rounded-lg" aria-busy="true" />
      ) : !sectionId ? (
        <EmptyState
          icon={Users}
          title={t('attendance.register.noSectionsTitle')}
          description={t('attendance.register.noSections')}
        />
      ) : (
        <MonthlyTable sectionId={sectionId} month={month} />
      )}
    </>
  )
}

function MonthlyTable({ sectionId, month }: { sectionId: string; month: string }) {
  const { t, i18n } = useTranslation()
  const n = (v: number) => localizeDigits(v, i18n.language)
  const report = useQuery(monthlyReportQuery(sectionId, month))
  const errs = useAttendanceError()
  const [downloading, setDownloading] = useState(false)

  if (report.error) return <ErrorState description={errs.message(report.error)} onRetry={() => void report.refetch()} />
  if (report.isPending) return <Skeleton className="h-60 w-full rounded-lg" aria-busy="true" />

  const r = report.data
  const title = `${r.class_name} · ${r.section_name} · ${formatMonth(r.month, i18n.language)}`
  return (
    <section className="space-y-3" aria-busy={report.isPlaceholderData || undefined}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-medium">{title}</h2>
        <Button
          variant="outline"
          disabled={downloading}
          onClick={async () => {
            setDownloading(true)
            try {
              await downloadMonthlyCsv(sectionId, month)
            } catch (err) {
              toast.error(errs.message(err))
            } finally {
              setDownloading(false)
            }
          }}
        >
          {downloading ? (
            <Loader2 className="size-4 animate-spin" aria-hidden />
          ) : (
            <Download className="size-4" aria-hidden />
          )}
          {t('attendance.monthly.csv')}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">{t('attendance.monthly.formula')}</p>
      {r.data.length === 0 ? (
        <EmptyState icon={Users} title={title} description={t('attendance.register.noStudents')} />
      ) : (
        <div className="rounded-lg border">
          <Table aria-label={t('attendance.monthly.table', { title })}>
            <TableHeader>
              <TableRow>
                <TableHead className="w-16">{t('attendance.register.roll')}</TableHead>
                <TableHead>{t('attendance.register.student')}</TableHead>
                <TableHead className="text-right">{t('attendance.status.present')}</TableHead>
                <TableHead className="text-right">{t('attendance.status.absent')}</TableHead>
                <TableHead className="text-right">{t('attendance.status.late')}</TableHead>
                <TableHead className="text-right">{t('attendance.status.leave')}</TableHead>
                <TableHead className="text-right">{t('attendance.monthly.days')}</TableHead>
                <TableHead className="text-right">{t('attendance.daily.percentage')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {r.data.map((s) => (
                <TableRow key={s.enrollment_id}>
                  <TableCell className="tabular-nums">{n(s.roll)}</TableCell>
                  <TableCell>
                    <span className="block font-medium">{s.full_name}</span>
                    {s.full_name_bn && (
                      <span className="block text-xs text-muted-foreground" lang="bn">
                        {s.full_name_bn}
                      </span>
                    )}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{n(s.present)}</TableCell>
                  <TableCell className="text-right tabular-nums">{n(s.absent)}</TableCell>
                  <TableCell className="text-right tabular-nums">{n(s.late)}</TableCell>
                  <TableCell className="text-right tabular-nums">{n(s.leave)}</TableCell>
                  <TableCell className="text-right tabular-nums">{n(s.marked)}</TableCell>
                  <TableCell className="text-right font-medium tabular-nums">
                    {formatPercent(s.percentage, i18n.language)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </section>
  )
}
