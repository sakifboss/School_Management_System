import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'

import { examsQuery } from '@/features/exams/api'
import { ExamsPage } from '@/features/exams/components/exams-page'

const id = z.string().uuid().optional().catch(undefined)

export const Route = createFileRoute('/_app/exams/')({
  // ?academic_year_id=&class_id= (no year = the active one, as in the API)
  validateSearch: z.object({ academic_year_id: id, class_id: id }),
  loaderDeps: ({ search }) => search,
  // prefetch, not ensure: a failed list shows its error inside the page.
  loader: ({ context: { queryClient }, deps }) => queryClient.prefetchQuery(examsQuery(deps)),
  component: ExamsPage,
})
