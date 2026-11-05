import { createFileRoute, Outlet } from '@tanstack/react-router'

import { requirePermission } from '@/lib/auth/permissions'

// /staff/*: the staff list, profiles, teaching assignments and class teachers.
export const Route = createFileRoute('/_app/staff')({
  beforeLoad: ({ context }) => requirePermission(context.me, 'staff:read'),
  component: Outlet,
})
