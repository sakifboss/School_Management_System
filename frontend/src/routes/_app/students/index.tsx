import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'

import { classesQuery, yearsQuery } from '@/features/academics/api'
import { studentsQuery } from '@/features/students/api'
import { StudentsPage } from '@/features/students/components/students-page'
import { listSearchSchema } from '@/lib/search'

const uuid = z.string().uuid().optional().catch(undefined)

export const Route = createFileRoute('/_app/students/')({
  // ?academic_year_id=&class_id=&section_id=&status=&q=&page=&page_size= (rule 5)
  validateSearch: listSearchSchema.extend({
    academic_year_id: uuid,
    class_id: uuid,
    section_id: uuid,
    status: z.enum(['active', 'transferred', 'graduated', 'dropped']).optional().catch(undefined),
  }),
  loaderDeps: ({ search }) => search,
  loader: ({ context: { queryClient }, deps }) =>
    Promise.all([
      // prefetch, not ensure: a failed list (e.g. 403 section_not_assigned)
      // must show its reason inside the page, not replace the whole page.
      queryClient.prefetchQuery(studentsQuery(deps)),
      queryClient.ensureQueryData(yearsQuery),
      queryClient.ensureQueryData(classesQuery),
    ]),
  component: StudentsPage,
})
