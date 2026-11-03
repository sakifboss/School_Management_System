import { createFileRoute } from '@tanstack/react-router'

import { allSubjectsQuery, classesQuery, classSubjectsQuery } from '@/features/academics/api'
import { ClassSubjectsPage } from '@/features/academics/components/class-subjects-page'

export const Route = createFileRoute('/_app/academics/class-subjects')({
  // Classes and subjects, then every class's subject list, before rendering.
  loader: async ({ context: { queryClient } }) => {
    const [classes] = await Promise.all([
      queryClient.ensureQueryData(classesQuery),
      queryClient.ensureQueryData(allSubjectsQuery),
    ])
    await Promise.all(classes.map((c) => queryClient.ensureQueryData(classSubjectsQuery(c.id))))
  },
  component: ClassSubjectsPage,
})
