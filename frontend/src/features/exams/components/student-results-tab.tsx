import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { Trophy } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { DateText } from '@/components/common/date-text'
import { EmptyState } from '@/components/common/empty-state'
import { ErrorState } from '@/components/common/error-state'
import { SelectField } from '@/components/common/select-field'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import type { StudentProfile } from '@/features/students/api'
import { localizeDigits } from '@/lib/format/numerals'

import { studentResultsQuery } from '../api'
import { useExamsError } from '../errors'
import { PdfButton } from './pdf-button'
import { PassBadge } from './results-page'

/** Student profile tab: published results of one enrollment (the current one first). */
export function StudentResultsTab({ student }: { student: StudentProfile }) {
  const { t } = useTranslation()
  const enrollments = [...student.enrollments].sort(
    (a, b) => Number(b.status === 'active') - Number(a.status === 'active'),
  )
  const [picked, setPicked] = useState<string | undefined>(undefined)
  const enrollment = enrollments.find((e) => e.id === picked) ?? enrollments[0]

  if (!enrollment)
    return <EmptyState icon={Trophy} title={t('exams.profile.title')} description={t('exams.profile.noEnrollment')} />
  return (
    <section className="space-y-4">
      {enrollments.length > 1 && (
        <div className="max-w-xs">
          <SelectField
            label={t('exams.profile.enrollment')}
            value={enrollment.id}
            options={enrollments.map((e) => ({
              value: e.id,
              label: `${e.academic_year_name} · ${e.class_name} · ${e.section_name}`,
            }))}
            onChange={(e) => setPicked(e.target.value)}
          />
        </div>
      )}
      <Results enrollmentId={enrollment.id} />
    </section>
  )
}

function Results({ enrollmentId }: { enrollmentId: string }) {
  const { t, i18n } = useTranslation()
  const n = (v: number | string) => localizeDigits(v, i18n.language)
  const results = useQuery(studentResultsQuery(enrollmentId))
  const errs = useExamsError()

  if (results.error)
    return <ErrorState description={errs.message(results.error)} onRetry={() => void results.refetch()} />
  if (results.isPending) return <Skeleton className="h-40 w-full rounded-lg" aria-busy="true" />
  if (results.data.length === 0)
    return <EmptyState icon={Trophy} title={t('exams.profile.title')} description={t('exams.profile.empty')} />

  return (
    <div className="overflow-x-auto rounded-lg border">
      <Table aria-label={t('exams.profile.title')}>
        <TableHeader>
          <TableRow className="bg-muted/50">
            <TableHead>{t('exams.list.name')}</TableHead>
            <TableHead>{t('exams.profile.published')}</TableHead>
            <TableHead className="text-right">{t('exams.results.marks')}</TableHead>
            <TableHead className="text-right">{t('exams.results.gpa')}</TableHead>
            <TableHead>{t('exams.results.grade')}</TableHead>
            <TableHead className="text-right">{t('exams.results.position')}</TableHead>
            <TableHead>{t('exams.results.result')}</TableHead>
            <TableHead>
              <span className="sr-only">{t('common.actions')}</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {results.data.map((r) => (
            <TableRow key={r.exam_id}>
              <TableCell>
                <Link
                  to="/exams/$examId/results/$enrollmentId"
                  params={{ examId: r.exam_id, enrollmentId }}
                  className="font-medium underline-offset-4 hover:underline"
                >
                  {r.exam_name}
                </Link>
              </TableCell>
              <TableCell>{r.published_at ? <DateText value={r.published_at} /> : t('common.none')}</TableCell>
              <TableCell className="text-right tabular-nums">
                {n(r.total_marks)} <span className="text-muted-foreground">/ {n(r.full_marks)}</span>
              </TableCell>
              <TableCell className="text-right font-medium tabular-nums">{n(r.gpa)}</TableCell>
              <TableCell>{r.letter_grade}</TableCell>
              <TableCell className="text-right tabular-nums">
                {r.merit_position === null ? t('common.none') : n(r.merit_position)}
              </TableCell>
              <TableCell>
                <PassBadge passed={r.passed} />
              </TableCell>
              <TableCell className="text-right">
                <PdfButton
                  compact
                  examId={r.exam_id}
                  enrollmentId={enrollmentId}
                  label={t('exams.profile.pdfOf', { exam: r.exam_name })}
                />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}
