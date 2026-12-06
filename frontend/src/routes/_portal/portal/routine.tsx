import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'

import { parentMeQuery } from '@/features/parent/api'
import { ChildRoutinePage } from '@/features/parent/components/child-routine-page'
import { studentSearch } from '@/features/parent/search'
import { requirePermission } from '@/lib/auth/permissions'

// /portal/routine?student=: a child's weekly class routine.
export const Route = createFileRoute('/_portal/portal/routine')({
  beforeLoad: ({ context }) => requirePermission(context.me, 'portal:guardian'),
  validateSearch: z.object({ student: studentSearch }),
  loader: ({ context: { queryClient } }) => queryClient.prefetchQuery(parentMeQuery),
  component: ChildRoutinePage,
})
