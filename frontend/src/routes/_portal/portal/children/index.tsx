import { createFileRoute } from '@tanstack/react-router'

import { parentMeQuery } from '@/features/parent/api'
import { ChildrenPage } from '@/features/parent/components/children-page'
import { requirePermission } from '@/lib/auth/permissions'

// /portal/children: "My children" (Parents panel).
export const Route = createFileRoute('/_portal/portal/children/')({
  beforeLoad: ({ context }) => requirePermission(context.me, 'portal:guardian'),
  loader: ({ context: { queryClient } }) => queryClient.prefetchQuery(parentMeQuery),
  component: ChildrenPage,
})
