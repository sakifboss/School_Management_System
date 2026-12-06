import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'

import { parentMeQuery } from '@/features/parent/api'
import { ChildAttendancePage } from '@/features/parent/components/child-attendance-page'
import { monthSearch, studentSearch } from '@/features/parent/search'
import { requirePermission } from '@/lib/auth/permissions'

// /portal/attendance?student=&month=YYYY-MM: a child's register by month.
export const Route = createFileRoute('/_portal/portal/attendance')({
  beforeLoad: ({ context }) => requirePermission(context.me, 'portal:guardian'),
  validateSearch: z.object({ student: studentSearch, month: monthSearch }),
  loader: ({ context: { queryClient } }) => queryClient.prefetchQuery(parentMeQuery),
  component: ChildAttendancePage,
})
