import { createFileRoute } from '@tanstack/react-router'

import { ExamPage } from '@/features/exams/components/exam-page'

export const Route = createFileRoute('/_app/exams/$examId/')({
  component: ExamPage,
})
