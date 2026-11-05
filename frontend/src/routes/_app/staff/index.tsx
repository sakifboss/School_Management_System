import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'

import { staffListQuery } from '@/features/staff/api'
import { StaffPage } from '@/features/staff/components/staff-page'
import { STAFF_STATUSES, STAFF_TYPES } from '@/features/staff/schemas'
import { listSearchSchema } from '@/lib/search'

export const Route = createFileRoute('/_app/staff/')({
  // ?staff_type=&status=&q=&page=&page_size= (rule 5)
  validateSearch: listSearchSchema.extend({
    staff_type: z.enum(STAFF_TYPES).optional().catch(undefined),
    status: z.enum(STAFF_STATUSES).optional().catch(undefined),
  }),
  loaderDeps: ({ search }) => search,
  // prefetch, not ensure: a failed list shows its error inside the page.
  loader: ({ context: { queryClient }, deps }) => queryClient.prefetchQuery(staffListQuery(deps)),
  component: StaffPage,
})
