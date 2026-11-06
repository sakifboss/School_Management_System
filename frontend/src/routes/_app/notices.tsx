import { createFileRoute, Outlet } from '@tanstack/react-router'

import { requirePermission } from '@/lib/auth/permissions'

// /notices/*: the notice board (everyone with notices:read), managed with notices:write.
export const Route = createFileRoute('/_app/notices')({
  beforeLoad: ({ context }) => requirePermission(context.me, 'notices:read'),
  component: Outlet,
})
