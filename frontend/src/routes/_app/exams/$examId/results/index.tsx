import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'

import { ResultsPage } from '@/features/exams/components/results-page'

export const Route = createFileRoute('/_app/exams/$examId/results/')({
  // ?section_id= (empty = the user's class-teacher section, else the first)
  validateSearch: z.object({ section_id: z.string().uuid().optional().catch(undefined) }),
  component: ResultsPage,
})
