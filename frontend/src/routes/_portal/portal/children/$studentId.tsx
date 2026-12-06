import { createFileRoute } from '@tanstack/react-router'

import { childQuery } from '@/features/parent/api'
import { ChildProfilePage } from '@/features/parent/components/child-profile-page'
import { requirePermission } from '@/lib/auth/permissions'

// /portal/children/<id>: a linked child's profile. Any other id gets 404
// from the API (the page says "not found"); the UI adds no rule of its own.
export const Route = createFileRoute('/_portal/portal/children/$studentId')({
  beforeLoad: ({ context }) => requirePermission(context.me, 'portal:guardian'),
  loader: ({ context: { queryClient }, params }) => queryClient.prefetchQuery(childQuery(params.studentId)),
  component: ChildProfilePage,
})
