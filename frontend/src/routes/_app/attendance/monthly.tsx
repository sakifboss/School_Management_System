import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'

import { yearsQuery } from '@/features/academics/api'
import { MonthlyReportPage } from '@/features/attendance/components/monthly-report-page'

export const Route = createFileRoute('/_app/attendance/monthly')({
  // ?section_id=&month=YYYY-MM (empty = the user's default section, this month)
  validateSearch: z.object({
    section_id: z.string().uuid().optional().catch(undefined),
    month: z
      .string()
      .regex(/^\d{4}-\d{2}$/)
      .optional()
      .catch(undefined),
  }),
  loader: ({ context: { queryClient } }) => queryClient.ensureQueryData(yearsQuery),
  component: MonthlyReportPage,
})
