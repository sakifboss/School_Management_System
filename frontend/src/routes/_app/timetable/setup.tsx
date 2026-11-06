import { createFileRoute } from '@tanstack/react-router'

import { SetupPage } from '@/features/timetable/components/setup-page'
import { requirePermission } from '@/lib/auth/permissions'

export const Route = createFileRoute('/_app/timetable/setup')({
  beforeLoad: ({ context }) => requirePermission(context.me, 'timetable:write'),
  component: SetupPage,
})
