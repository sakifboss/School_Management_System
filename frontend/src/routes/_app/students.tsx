import { createFileRoute, Outlet } from '@tanstack/react-router'

import { requirePermission } from '@/lib/auth/permissions'

// /students/*: list, admission, import, promotion and profiles.
export const Route = createFileRoute('/_app/students')({
  beforeLoad: ({ context }) => requirePermission(context.me, 'students:read'),
  component: Outlet,
})
