import { createFileRoute, Link, notFound } from '@tanstack/react-router'
import { FileQuestion } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { EmptyState } from '@/components/common/empty-state'
import { Button } from '@/components/ui/button'
import { marksheetQuery } from '@/features/exams/api'
import { MarksheetPage } from '@/features/exams/components/marksheet-page'
import { isApiError } from '@/lib/api/errors'

export const Route = createFileRoute('/_app/exams/$examId/results/$enrollmentId')({
  loader: async ({ context, params }) => {
    try {
      await context.queryClient.ensureQueryData(marksheetQuery(params.examId, params.enrollmentId))
    } catch (err) {
      // No published result for this student (or the exam was unlocked).
      if (isApiError(err) && err.status === 404) throw notFound()
      throw err
    }
  },
  notFoundComponent: MarksheetNotFound,
  component: MarksheetPage,
})

function MarksheetNotFound() {
  const { t } = useTranslation()
  const { examId } = Route.useParams()
  return (
    <EmptyState
      icon={FileQuestion}
      title={t('exams.results.noMarksheet')}
      description={t('exams.results.noMarksheetHint')}
      action={
        <Button asChild variant="outline">
          <Link to="/exams/$examId" params={{ examId }}>
            {t('exams.results.backToExam')}
          </Link>
        </Button>
      }
    />
  )
}
