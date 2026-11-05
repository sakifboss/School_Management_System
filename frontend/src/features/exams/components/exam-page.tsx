import { useSuspenseQuery } from '@tanstack/react-query'
import { getRouteApi, Link, useNavigate } from '@tanstack/react-router'
import { LockOpen, NotebookPen, Send, Settings2, Trash2, Trophy } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { Can } from '@/components/common/can'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { DateText } from '@/components/common/date-text'
import { Button } from '@/components/ui/button'

import { examQuery, useDeleteExam, type Exam } from '../api'
import { useExamsError } from '../errors'
import { BackToExams } from './exam-setup'
import { ExamStatusBadge } from './exam-status-badge'
import { ExamSubjectsTable } from './exam-subjects-table'
import { ExamDates } from './exams-page'
import { PublishDialog } from './publish-dialog'
import { UnlockDialog } from './unlock-dialog'

const route = getRouteApi('/_app/exams/$examId/')

/** One exam: its subjects and schemes, and what can be done next. */
export function ExamPage() {
  const { t } = useTranslation()
  const { examId } = route.useParams()
  const { data: exam } = useSuspenseQuery(examQuery(examId))
  const draft = exam.status === 'draft'

  return (
    <div className="space-y-6">
      <BackToExams />
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">{exam.name}</h1>
          <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <span>{exam.class_name}</span>
            <span aria-hidden>·</span>
            <ExamDates exam={exam} />
            <ExamStatusBadge status={exam.status} />
          </div>
          {exam.published_at && (
            <p className="text-sm text-muted-foreground">
              {t('exams.exam.publishedAt')} <DateText value={exam.published_at} variant="datetime" />
            </p>
          )}
        </div>
        <ExamActions exam={exam} />
      </header>

      <div className="flex flex-wrap gap-2">
        <Button asChild variant={draft ? 'default' : 'outline'}>
          <Link to="/exams/$examId/marks" params={{ examId }}>
            <NotebookPen className="size-4" aria-hidden />
            {draft ? t('exams.actions.enterMarks') : t('exams.actions.viewMarks')}
          </Link>
        </Button>
        {!draft && (
          <Button asChild>
            <Link to="/exams/$examId/results" params={{ examId }}>
              <Trophy className="size-4" aria-hidden />
              {t('exams.actions.results')}
            </Link>
          </Button>
        )}
      </div>

      <section className="space-y-2" aria-labelledby="exam-subjects">
        <h2 id="exam-subjects" className="font-medium">
          {t('exams.subjects.title')}
        </h2>
        <p className="text-sm text-muted-foreground">{t('exams.subjects.schemeHint')}</p>
        <ExamSubjectsTable subjects={exam.subjects} />
      </section>
    </div>
  )
}

function ExamActions({ exam }: { exam: Exam }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const remove = useDeleteExam()
  const errs = useExamsError()
  const [dialog, setDialog] = useState<null | 'publish' | 'unlock' | 'delete'>(null)
  const draft = exam.status === 'draft'
  const close = (open: boolean) => {
    if (!open) setDialog(null)
  }

  return (
    <div className="flex flex-wrap gap-2">
      {draft && (
        <Can permission="exams:write">
          <Button asChild variant="outline">
            <Link to="/exams/$examId/setup" params={{ examId: exam.id }} search={{ step: 'subjects' }}>
              <Settings2 className="size-4" aria-hidden />
              {t('exams.actions.setup')}
            </Link>
          </Button>
        </Can>
      )}
      <Can permission="exams:publish">
        {draft ? (
          <Button onClick={() => setDialog('publish')}>
            <Send className="size-4" aria-hidden />
            {t('exams.actions.publish')}
          </Button>
        ) : (
          <Button variant="outline" onClick={() => setDialog('unlock')}>
            <LockOpen className="size-4" aria-hidden />
            {t('exams.actions.unlock')}
          </Button>
        )}
      </Can>
      {draft && (
        <Can permission="exams:write">
          <Button variant="outline" className="text-destructive" onClick={() => setDialog('delete')}>
            <Trash2 className="size-4" aria-hidden />
            {t('common.delete')}
          </Button>
        </Can>
      )}

      <PublishDialog exam={exam} open={dialog === 'publish'} onOpenChange={close} />
      <UnlockDialog exam={exam} open={dialog === 'unlock'} onOpenChange={close} />
      <ConfirmDialog
        open={dialog === 'delete'}
        onOpenChange={close}
        title={t('exams.exam.deleteTitle', { name: exam.name })}
        description={t('exams.exam.deleteHint')}
        confirmLabel={t('common.delete')}
        destructive
        onConfirm={async () => {
          try {
            await remove.mutateAsync(exam.id)
            toast.success(t('common.deleted'))
            await navigate({ to: '/exams' })
          } catch (err) {
            toast.error(errs.message(err))
            throw err
          }
        }}
      />
    </div>
  )
}
