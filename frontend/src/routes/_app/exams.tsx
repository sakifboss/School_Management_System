import { createFileRoute, Outlet } from '@tanstack/react-router'

import { requirePermission } from '@/lib/auth/permissions'

// /exams/*: the exam list, the setup wizard, marks entry and results.
export const Route = createFileRoute('/_app/exams')({
  beforeLoad: ({ context }) => requirePermission(context.me, 'exams:read'),
  component: Outlet,
})
