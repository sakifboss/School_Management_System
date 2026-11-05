import { useSuspenseQuery } from '@tanstack/react-query'
import { getRouteApi, Link } from '@tanstack/react-router'
import { ArrowLeft } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { Badge } from '@/components/ui/badge'
import { Card, CardContent } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { localizeDigits } from '@/lib/format/numerals'
import { cn } from '@/lib/utils'

import { marksheetQuery, type MarksheetSubject } from '../api'
import { PARTS, type Part } from '../marks-grid'
import { PdfButton } from './pdf-button'
import { PassBadge } from './results-page'

const route = getRouteApi('/_app/exams/$examId/results/$enrollmentId')

/** One student's marksheet. Every grade, GPA and position is the API's (rule 11). */
export function MarksheetPage() {
  const { t, i18n } = useTranslation()
  const n = (v: number | string) => localizeDigits(v, i18n.language)
  const { examId, enrollmentId } = route.useParams()
  const { data: m } = useSuspenseQuery(marksheetQuery(examId, enrollmentId))
  // Parts no subject has (e.g. practical in a class without labs) get no column.
  const parts = PARTS.filter((p) => m.subjects.some((s) => s[`${p}_full`] > 0))

  const summary: [string, string][] = [
    [t('exams.results.gpa'), n(m.gpa)],
    [t('exams.results.grade'), m.letter_grade],
    [t('exams.results.marks'), `${n(m.total_marks)} / ${n(m.full_marks)}`],
    [
      t('exams.results.position'),
      m.merit_position === null
        ? t('common.none')
        : t('exams.results.positionOf', { position: n(m.merit_position), size: n(m.section_size) }),
    ],
  ]

  return (
    <div className="space-y-6">
      <Link
        to="/exams/$examId/results"
        params={{ examId }}
        search={{ section_id: undefined }}
        className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" aria-hidden />
        {t('exams.results.title')}
      </Link>

      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <p className="text-sm text-muted-foreground">{t('exams.results.marksheetOf', { exam: m.exam_name })}</p>
          <h1 className="text-2xl font-semibold tracking-tight">{m.full_name}</h1>
          {m.full_name_bn && (
            <p className="text-muted-foreground" lang="bn">
              {m.full_name_bn}
            </p>
          )}
          <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <span className="font-mono">{m.student_code}</span>
            <span>
              {m.class_name} · {m.section_name} · {t('students.list.rollShort', { roll: n(m.roll) })}
            </span>
            <PassBadge passed={m.passed} failedSubjects={m.failed_subjects} />
          </p>
        </div>
        <PdfButton examId={examId} enrollmentId={enrollmentId} />
      </header>

      <dl className="grid gap-3 sm:grid-cols-4">
        {summary.map(([label, value]) => (
          <Card key={label} className="py-4">
            <CardContent>
              <dt className="text-xs text-muted-foreground">{label}</dt>
              <dd className="text-2xl font-semibold tabular-nums">{value}</dd>
            </CardContent>
          </Card>
        ))}
      </dl>

      <div className="overflow-x-auto rounded-lg border">
        <Table aria-label={t('exams.results.subjectsTable')}>
          <TableHeader>
            <TableRow className="bg-muted/50">
              <TableHead>{t('exams.subjects.subject')}</TableHead>
              {parts.map((p) => (
                <TableHead key={p} className="text-right">
                  {t(`academics.subjects.${p}`)}
                </TableHead>
              ))}
              <TableHead className="text-right">{t('academics.subjects.total')}</TableHead>
              <TableHead className="text-right">{t('exams.results.gradePoint')}</TableHead>
              <TableHead>{t('exams.results.grade')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {m.subjects.map((s) => (
              <TableRow key={s.subject_id} className={cn(s.failed && 'bg-destructive/5')}>
                <TableCell>
                  <span className="flex flex-wrap items-center gap-1.5">
                    <span className="font-mono text-xs text-muted-foreground">{s.code}</span>
                    <span className="font-medium">{s.name}</span>
                    {s.optional && <Badge variant="outline">{t('exams.subjects.optional')}</Badge>}
                    {s.absent && <Badge variant="secondary">{t('exams.marks.absent')}</Badge>}
                  </span>
                </TableCell>
                {parts.map((p) => (
                  <TableCell key={p} className="text-right tabular-nums">
                    <PartMark subject={s} part={p} />
                  </TableCell>
                ))}
                <TableCell className="text-right font-medium tabular-nums">
                  {n(s.obtained)} <span className="font-normal text-muted-foreground">/ {n(s.full)}</span>
                </TableCell>
                <TableCell className="text-right tabular-nums">{n(s.grade_point)}</TableCell>
                <TableCell className={cn(s.failed && 'font-semibold text-destructive')}>{s.letter_grade}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  )
}

function PartMark({ subject: s, part }: { subject: MarksheetSubject; part: Part }) {
  const { t, i18n } = useTranslation()
  const full = s[`${part}_full`]
  const v = s[part]
  if (full === 0) return <span className="text-muted-foreground">—</span>
  const failed = s.failed_parts.includes(part)
  return (
    <span className={cn(failed && 'font-semibold text-destructive')}>
      {v === null ? t('common.none') : localizeDigits(v, i18n.language)}
      {failed && <span className="sr-only"> {t('exams.results.failedPart')}</span>}
    </span>
  )
}
