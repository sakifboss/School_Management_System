import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'

import { classesQuery, classSubjectsQuery, yearsQuery } from '@/features/academics/api'
import { assignmentsQuery, teachersQuery } from '@/features/staff/api'
import { AssignmentsPage } from '@/features/staff/components/assignments-page'

const uuid = z.string().uuid().optional().catch(undefined)

export const Route = createFileRoute('/_app/staff/assignments')({
  // ?academic_year_id=&class_id= (empty year = the active one, empty class = the first)
  validateSearch: z.object({ academic_year_id: uuid, class_id: uuid }),
  loaderDeps: ({ search }) => search,
  loader: async ({ context: { queryClient }, deps }) => {
    const [classes] = await Promise.all([
      queryClient.ensureQueryData(classesQuery),
      queryClient.ensureQueryData(yearsQuery),
    ])
    const classId = classes.find((c) => c.id === deps.class_id)?.id ?? classes[0]?.id
    // prefetch: a failure (e.g. no active year) shows inside the page.
    await Promise.all([
      queryClient.prefetchQuery(teachersQuery),
      classId && queryClient.prefetchQuery(classSubjectsQuery(classId)),
      classId &&
        queryClient.prefetchQuery(assignmentsQuery({ academic_year_id: deps.academic_year_id, class_id: classId })),
    ])
  },
  component: AssignmentsPage,
})
