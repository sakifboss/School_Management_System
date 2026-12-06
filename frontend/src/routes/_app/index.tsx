import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'

import { DashboardPage } from '@/features/dashboard/components/dashboard-page'

const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .optional()
  .catch(undefined)

// "/": the dashboard for the signed-in user's role (admin, teacher, accountant).
// ?from=&to= is the admin's fee-collection period: both dates or neither
// (half a period in the URL is dropped; the API checks the rest).
export const Route = createFileRoute('/_app/')({
  validateSearch: z
    .object({ from: date, to: date })
    .transform((s) => (s.from && s.to ? s : { from: undefined, to: undefined })),
  component: DashboardPage,
})
