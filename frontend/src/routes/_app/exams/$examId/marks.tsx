import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'

import { marksQuery } from '@/features/exams/api'
import { MarksPage } from '@/features/exams/components/marks-page'

const id = z.string().uuid().optional().catch(undefined)

export const Route = createFileRoute('/_app/exams/$examId/marks')({
  // ?subject_id=<exam subject>&section_id= (empty = the user's own subject / section)
  validateSearch: z.object({ subject_id: id, section_id: id }),
  loaderDeps: ({ search }) => search,
  // With both in the URL the grid starts loading before render.
  loader: ({ context: { queryClient }, params, deps }) =>
    deps.subject_id && deps.section_id
      ? queryClient.prefetchQuery(marksQuery(params.examId, deps.subject_id, deps.section_id))
      : undefined,
  component: MarksPage,
})
