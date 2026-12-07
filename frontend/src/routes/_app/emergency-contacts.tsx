import { createFileRoute } from '@tanstack/react-router'

import { emergencyQuery } from '@/features/emergency/api'
import { EmergencyPage } from '@/features/emergency/components/emergency-page'
import { requirePermission } from '@/lib/auth/permissions'

// /emergency-contacts: the office manages the school's emergency numbers.
export const Route = createFileRoute('/_app/emergency-contacts')({
  beforeLoad: ({ context }) => requirePermission(context.me, 'emergency:write'),
  // prefetch, not ensure: a failed load shows its error inside the page.
  loader: ({ context: { queryClient } }) => queryClient.prefetchQuery(emergencyQuery),
  component: EmergencyPage,
})
