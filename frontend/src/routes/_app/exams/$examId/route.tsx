import { createFileRoute, Link, notFound, Outlet } from '@tanstack/react-router'
import { FileQuestion } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { EmptyState } from '@/components/common/empty-state'
import { Button } from '@/components/ui/button'
import { examQuery } from '@/features/exams/api'
import { isApiError } from '@/lib/api/errors'

// Every /exams/$examId/* page needs the exam (subjects, schemes, status):
// it is loaded once here, so the pages below read it without suspending.
export const Route = createFileRoute('/_app/exams/$examId')({
  loader: async ({ context, params }) => {
    try {
      await context.queryClient.ensureQueryData(examQuery(params.examId))
    } catch (err) {
      if (isApiError(err) && err.status === 404) throw notFound()
      throw err
    }
  },
  notFoundComponent: ExamNotFound,
  component: Outlet,
})

function ExamNotFound() {
  const { t } = useTranslation()
  return (
    <EmptyState
      icon={FileQuestion}
      title={t('exams.exam.notFound')}
      description={t('exams.exam.notFoundHint')}
      action={
        <Button asChild variant="outline">
          <Link to="/exams">{t('exams.backToList')}</Link>
        </Button>
      }
    />
  )
}
