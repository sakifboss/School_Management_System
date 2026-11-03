import { createFileRoute } from '@tanstack/react-router'

import { yearsQuery } from '@/features/academics/api'
import { YearsPage } from '@/features/academics/components/years-page'

export const Route = createFileRoute('/_app/academics/years')({
  // Start loading before the page renders; the page reads the same query.
  loader: ({ context }) => context.queryClient.ensureQueryData(yearsQuery),
  component: YearsPage,
})
