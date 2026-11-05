import { useQuery, useSuspenseQuery } from '@tanstack/react-query'
import { getRouteApi, Link, useNavigate } from '@tanstack/react-router'
import { ArrowLeft, Check, Lock, NotebookPen } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { PageHeader } from '@/components/common/page-header'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { yearsQuery } from '@/features/academics/api'
import { localizeDigits } from '@/lib/format/numerals'
import { cn } from '@/lib/utils'

import { examQuery, type Exam, type ExamSubject } from '../api'
import { SETUP_STEPS, type SetupStep } from '../schemas'
import { ExamDetailsForm } from './exam-details-form'
import { ExamSubjectDialog } from './exam-subject-dialog'
import { ExamSubjectsTable } from './exam-subjects-table'
import { ExamDates } from './exams-page'

/** "1 Details · 2 Subjects & marks · 3 Review". Later steps are links once the exam exists. */
function ExamSteps({ current, examId }: { current: SetupStep; examId?: string }) {
  const { t, i18n } = useTranslation()
  const at = SETUP_STEPS.indexOf(current)
  return (
    <nav aria-label={t('exams.setup.steps')}>
      <ol className="flex flex-wrap gap-2">
        {SETUP_STEPS.map((step, i) => {
          const body = (
            <>
              <span
                className={cn(
                  'flex size-6 items-center justify-center rounded-full border text-xs',
                  i < at && 'border-primary bg-primary text-primary-foreground',
                  i === at && 'border-primary text-primary',
                )}
                aria-hidden
              >
                {i < at ? <Check className="size-3.5" /> : localizeDigits(i + 1, i18n.language)}
              </span>
              {t(`exams.setup.step.${step}`)}
            </>
          )
          const cls = 'flex items-center gap-2 rounded-md px-2 py-1 text-sm'
          return (
            <li key={step}>
              {examId && i !== at ? (
                <Link
                  to="/exams/$examId/setup"
                  params={{ examId }}
                  search={{ step }}
                  className={cn(cls, 'text-muted-foreground hover:bg-muted hover:text-foreground')}
                >
                  {body}
                </Link>
              ) : (
                <span
                  className={cn(cls, i === at ? 'font-medium' : 'text-muted-foreground')}
                  aria-current={i === at ? 'step' : undefined}
                >
                  {body}
                </span>
              )}
            </li>
          )
        })}
      </ol>
    </nav>
  )
}

const newRoute = getRouteApi('/_app/exams/new')

/** /exams/new: step 1 creates the exam (the class's subjects are copied in), then step 2. */
export function NewExamPage() {
  const { t } = useTranslation()
  const { class_id } = newRoute.useSearch()
  const navigate = useNavigate()
  return (
    <div className="space-y-6">
      <BackToExams />
      <PageHeader title={t('exams.setup.newTitle')} description={t('exams.setup.newHint')} />
      <ExamSteps current="details" />
      <Card>
        <CardContent>
          <ExamDetailsForm
            defaultClassId={class_id}
            submitLabel={t('exams.setup.createAndContinue')}
            onDone={(exam) =>
              void navigate({ to: '/exams/$examId/setup', params: { examId: exam.id }, search: { step: 'subjects' } })
            }
          />
        </CardContent>
      </Card>
    </div>
  )
}

const setupRoute = getRouteApi('/_app/exams/$examId/setup')

/** /exams/$examId/setup?step=: the wizard for an exam that exists (draft only). */
export function ExamSetupPage() {
  const { t } = useTranslation()
  const { examId } = setupRoute.useParams()
  const { step } = setupRoute.useSearch()
  const navigate = setupRoute.useNavigate()
  const { data: exam } = useSuspenseQuery(examQuery(examId))
  const go = (next: SetupStep) => void navigate({ to: '.', search: { step: next } })

  return (
    <div className="space-y-6">
      <BackToExam exam={exam} />
      <PageHeader
        title={t('exams.setup.title', { name: exam.name })}
        description={`${exam.class_name} · ${t(`exams.status.${exam.status}`)}`}
      />
      <ExamSteps current={step} examId={exam.id} />
      {exam.status === 'published' ? (
        <p className="flex items-start gap-2 rounded-lg border bg-muted/40 p-3 text-sm">
          <Lock className="mt-0.5 size-4 shrink-0" aria-hidden />
          {t('exams.setup.locked')}
        </p>
      ) : step === 'details' ? (
        <Card>
          <CardContent>
            <ExamDetailsForm exam={exam} submitLabel={t('exams.setup.saveAndContinue')} onDone={() => go('subjects')} />
          </CardContent>
        </Card>
      ) : step === 'subjects' ? (
        <SubjectsStep exam={exam} onBack={() => go('details')} onNext={() => go('review')} />
      ) : (
        <ReviewStep exam={exam} onBack={() => go('subjects')} />
      )}
    </div>
  )
}

function SubjectsStep({ exam, onBack, onNext }: { exam: Exam; onBack: () => void; onNext: () => void }) {
  const { t } = useTranslation()
  const [editing, setEditing] = useState<ExamSubject | null>(null)
  return (
    <section className="space-y-4" aria-labelledby="subjects-step">
      <div>
        <h2 id="subjects-step" className="font-medium">
          {t('exams.setup.step.subjects')}
        </h2>
        <p className="text-sm text-muted-foreground">{t('exams.setup.subjectsHint')}</p>
      </div>
      {exam.subjects.length === 0 ? (
        <p className="rounded-lg border bg-muted/40 p-3 text-sm">{t('exams.setup.noSubjects')}</p>
      ) : (
        <ExamSubjectsTable subjects={exam.subjects} onEdit={setEditing} />
      )}
      <StepButtons onBack={onBack} next={<Button onClick={onNext}>{t('common.next')}</Button>} />
      <ExamSubjectDialog examId={exam.id} subject={editing} onOpenChange={(open) => !open && setEditing(null)} />
    </section>
  )
}

function ReviewStep({ exam, onBack }: { exam: Exam; onBack: () => void }) {
  const { t, i18n } = useTranslation()
  const years = useQuery(yearsQuery)
  const year = years.data?.find((y) => y.id === exam.academic_year_id)
  const total = exam.subjects.reduce((sum, s) => sum + (s.is_optional ? 0 : 1), 0)
  const rows: [string, ReactNode][] = [
    [t('exams.fields.name'), exam.name],
    [t('exams.fields.class'), exam.class_name],
    [t('exams.list.year'), year?.name ?? '—'],
    [t('exams.list.dates'), <ExamDates key="d" exam={exam} />],
    [
      t('exams.setup.subjectCount'),
      t('exams.setup.subjectCountValue', {
        subjects: localizeDigits(exam.subjects.length, i18n.language),
        compulsory: localizeDigits(total, i18n.language),
      }),
    ],
  ]
  return (
    <section className="space-y-4" aria-labelledby="review-step">
      <h2 id="review-step" className="font-medium">
        {t('exams.setup.step.review')}
      </h2>
      <Card>
        <CardContent>
          <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
            {rows.map(([label, value]) => (
              <div key={label} className="space-y-0.5">
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd className="text-sm">{value}</dd>
              </div>
            ))}
          </dl>
        </CardContent>
      </Card>
      <ExamSubjectsTable subjects={exam.subjects} />
      <p className="text-sm text-muted-foreground">{t('exams.setup.reviewHint')}</p>
      <StepButtons
        onBack={onBack}
        next={
          <>
            <Button asChild variant="outline">
              <Link to="/exams/$examId" params={{ examId: exam.id }}>
                {t('exams.setup.finish')}
              </Link>
            </Button>
            <Button asChild>
              <Link to="/exams/$examId/marks" params={{ examId: exam.id }}>
                <NotebookPen className="size-4" aria-hidden />
                {t('exams.actions.enterMarks')}
              </Link>
            </Button>
          </>
        }
      />
    </section>
  )
}

function StepButtons({ onBack, next }: { onBack: () => void; next: ReactNode }) {
  const { t } = useTranslation()
  return (
    <div className="flex flex-wrap justify-between gap-2">
      <Button variant="outline" onClick={onBack}>
        <ArrowLeft className="size-4" aria-hidden />
        {t('common.back')}
      </Button>
      <div className="flex flex-wrap gap-2">{next}</div>
    </div>
  )
}

export function BackToExams() {
  const { t } = useTranslation()
  return (
    <Link to="/exams" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
      <ArrowLeft className="size-4" aria-hidden />
      {t('exams.backToList')}
    </Link>
  )
}

export function BackToExam({ exam }: { exam: Pick<Exam, 'id' | 'name'> }) {
  return (
    <Link
      to="/exams/$examId"
      params={{ examId: exam.id }}
      className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
    >
      <ArrowLeft className="size-4" aria-hidden />
      {exam.name}
    </Link>
  )
}
