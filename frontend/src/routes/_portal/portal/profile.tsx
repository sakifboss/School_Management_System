import { createFileRoute } from '@tanstack/react-router'

import { parentMeQuery } from '@/features/parent/api'
import { ParentProfilePage } from '@/features/parent/components/parent-profile-page'
import { requirePermission } from '@/lib/auth/permissions'

// /portal/profile: the guardian's own details and children.
export const Route = createFileRoute('/_portal/portal/profile')({
  beforeLoad: ({ context }) => requirePermission(context.me, 'portal:guardian'),
  loader: ({ context: { queryClient } }) => queryClient.prefetchQuery(parentMeQuery),
  component: ParentProfilePage,
})
