import { createFileRoute } from '@tanstack/react-router'

import { subjectsQuery } from '@/features/academics/api'
import { SubjectsPage } from '@/features/academics/components/subjects-page'
import { listSearchSchema } from '@/lib/search'

export const Route = createFileRoute('/_app/academics/subjects')({
  // ?page=&page_size=&q= — validated, with defaults for bad values.
  validateSearch: listSearchSchema,
  // Re-run the loader when the search params change.
  loaderDeps: ({ search }) => search,
  loader: ({ context, deps }) => context.queryClient.ensureQueryData(subjectsQuery(deps)),
  component: SubjectsPage,
})
