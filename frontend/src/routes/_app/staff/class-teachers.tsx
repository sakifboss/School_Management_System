import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'

import { classesQuery, yearsQuery } from '@/features/academics/api'
import { classTeachersQuery, teachersQuery } from '@/features/staff/api'
import { ClassTeachersPage } from '@/features/staff/components/class-teachers-page'

export const Route = createFileRoute('/_app/staff/class-teachers')({
  // ?academic_year_id= (empty = the active year)
  validateSearch: z.object({ academic_year_id: z.string().uuid().optional().catch(undefined) }),
  loaderDeps: ({ search }) => search,
  loader: ({ context: { queryClient }, deps }) =>
    Promise.all([
      queryClient.ensureQueryData(classesQuery),
      queryClient.ensureQueryData(yearsQuery),
      // prefetch: a failure (e.g. no active year) shows inside the page.
      queryClient.prefetchQuery(teachersQuery),
      queryClient.prefetchQuery(classTeachersQuery(deps.academic_year_id)),
    ]),
  component: ClassTeachersPage,
})
