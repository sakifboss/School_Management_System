import { createFileRoute } from '@tanstack/react-router'

import { DashboardPage } from '@/features/dashboard/components/dashboard-page'

// "/": the dashboard for the signed-in user's role (admin, teacher, accountant).
export const Route = createFileRoute('/_app/')({
  component: DashboardPage,
})
