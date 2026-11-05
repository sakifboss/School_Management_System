import { useQuery, useSuspenseQuery } from '@tanstack/react-query'
import { getRouteApi, Link } from '@tanstack/react-router'
import { Trophy } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { EmptyState } from '@/components/common/empty-state'
import { ErrorState } from '@/components/common/error-state'
import { SelectField } from '@/components/common/select-field'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { defaultSection, useMySections } from '@/features/staff/my-sections'
import { localizeDigits } from '@/lib/format/numerals'

import { examQuery, resultsQuery, type Exam } from '../api'
import { useExamsError } from '../errors'
import { BackToExam } from './exam-setup'
import { PdfButton } from './pdf-button'

const route = getRouteApi('/_app/exams/$examId/results/')

/** /exams/$examId/results?section_id=: a section's merit list, as ranked by the API. */
export function ResultsPage() {
  const { t } = useTranslation()
  const { examId } = route.useParams()
  const search = route.useSearch()
  const navigate = route.useNavigate()
  const { data: exam } = useSuspenseQuery(examQuery(examId))
  const sections = useMySections()
  const choices = sections.choices.filter((c) => c.classId === exam.class_id)
  const sectionId = search.section_id ?? defaultSection(choices)

  return (
    <div className="space-y-6">
      <BackToExam exam={exam} />
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">{t('exams.results.title')}</h1>
        <p className="text-sm text-muted-foreground">
          {exam.name} · {exam.class_name}
        </p>
      </header>

      {exam.status !== 'published' ? (
        <EmptyState
          icon={Trophy}
          title={t('exams.results.notPublishedTitle')}
          description={t('exams.results.notPublished')}
          action={
            <Button asChild variant="outline">
              <Link to="/exams/$examId" params={{ examId }}>
                {exam.name}
              </Link>
            </Button>
          }
        />
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <SelectField
              label={t('exams.marks.section')}
              value={sectionId ?? ''}
              options={choices.map((c) => ({ value: c.sectionId, label: c.label }))}
              onChange={(e) => void navigate({ to: '.', search: { section_id: e.target.value } })}
            />
          </div>
          {sections.error ? (
            <ErrorState onRetry={() => void sections.refetch()} />
          ) : sections.isPending ? (
            <Skeleton className="h-72 w-full rounded-lg" aria-busy="true" />
          ) : !sectionId ? (
            <EmptyState
              icon={Trophy}
              title={t('exams.marks.noSectionsTitle')}
              description={t('exams.marks.noSections')}
            />
          ) : (
            <MeritList exam={exam} sectionId={sectionId} />
          )}
        </>
      )}
    </div>
  )
}

function MeritList({ exam, sectionId }: { exam: Exam; sectionId: string }) {
  const { t, i18n } = useTranslation()
  const n = (v: number | string) => localizeDigits(v, i18n.language)
  const results = useQuery(resultsQuery(exam.id, sectionId))
  const errs = useExamsError()

  if (results.error)
    return <ErrorState description={errs.message(results.error)} onRetry={() => void results.refetch()} />
  if (results.isPending) return <Skeleton className="h-72 w-full rounded-lg" aria-busy="true" />
  const r = results.data
  const title = `${exam.class_name} · ${r.section_name}`
  const stats: [string, number][] = [
    [t('exams.results.passed'), r.passed],
    [t('exams.results.failed'), r.failed],
    [t('exams.results.goldenAPlus'), r.golden_a_plus],
  ]

  return (
    <section className="space-y-4" aria-labelledby="merit-title">
      <h2 id="merit-title" className="font-medium">
        {t('exams.results.meritOf', { section: title })}
      </h2>
      <dl className="grid gap-3 sm:grid-cols-3">
        {stats.map(([label, value]) => (
          <Card key={label} className="py-4">
            <CardContent>
              <dt className="text-xs text-muted-foreground">{label}</dt>
              <dd className="text-2xl font-semibold tabular-nums">{n(value)}</dd>
            </CardContent>
          </Card>
        ))}
      </dl>
      {r.data.length === 0 ? (
        <EmptyState icon={Trophy} title={title} description={t('exams.results.empty')} />
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <Table aria-label={t('exams.results.table', { section: title })}>
            <TableHeader>
              <TableRow className="bg-muted/50">
                <TableHead className="w-20">{t('exams.results.position')}</TableHead>
                <TableHead className="w-16">{t('exams.marks.roll')}</TableHead>
                <TableHead>{t('exams.marks.student')}</TableHead>
                <TableHead className="text-right">{t('exams.results.marks')}</TableHead>
                <TableHead className="text-right">{t('exams.results.gpa')}</TableHead>
                <TableHead>{t('exams.results.grade')}</TableHead>
                <TableHead>{t('exams.results.result')}</TableHead>
                <TableHead>
                  <span className="sr-only">{t('common.actions')}</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {r.data.map((row) => (
                <TableRow key={row.enrollment_id}>
                  <TableCell className="font-medium tabular-nums">
                    {row.merit_position === null ? t('common.none') : n(row.merit_position)}
                  </TableCell>
                  <TableCell className="tabular-nums">{n(row.roll)}</TableCell>
                  <TableCell>
                    <Link
                      to="/exams/$examId/results/$enrollmentId"
                      params={{ examId: exam.id, enrollmentId: row.enrollment_id }}
                      className="inline-flex flex-col font-medium underline-offset-4 hover:underline"
                    >
                      <span>{row.full_name}</span>
                      {row.full_name_bn && (
                        <span className="text-xs font-normal text-muted-foreground" lang="bn">
                          {row.full_name_bn}
                        </span>
                      )}
                    </Link>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {n(row.total_marks)} <span className="text-muted-foreground">/ {n(row.full_marks)}</span>
                  </TableCell>
                  {/* GPA as the API sends it ("4.83"): never computed here (rule 11). */}
                  <TableCell className="text-right font-medium tabular-nums">{n(row.gpa)}</TableCell>
                  <TableCell>{row.letter_grade}</TableCell>
                  <TableCell>
                    <PassBadge passed={row.passed} failedSubjects={row.failed_subjects} />
                  </TableCell>
                  <TableCell className="text-right">
                    <PdfButton
                      compact
                      examId={exam.id}
                      enrollmentId={row.enrollment_id}
                      label={t('exams.results.pdfOf', { name: row.full_name })}
                    />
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

export function PassBadge({ passed, failedSubjects }: { passed: boolean; failedSubjects?: number }) {
  const { t, i18n } = useTranslation()
  return passed ? (
    <Badge className="bg-emerald-100 text-emerald-900 dark:bg-emerald-500/15 dark:text-emerald-200">
      {t('exams.results.pass')}
    </Badge>
  ) : (
    <Badge variant="destructive">
      {failedSubjects
        ? t('exams.results.failIn', { subjects: localizeDigits(failedSubjects, i18n.language) })
        : t('exams.results.fail')}
    </Badge>
  )
}
