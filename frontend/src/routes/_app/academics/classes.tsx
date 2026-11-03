import { createFileRoute } from '@tanstack/react-router'

import { classesQuery } from '@/features/academics/api'
import { ClassesPage } from '@/features/academics/components/classes-page'

export const Route = createFileRoute('/_app/academics/classes')({
  loader: ({ context }) => context.queryClient.ensureQueryData(classesQuery),
  component: ClassesPage,
})
