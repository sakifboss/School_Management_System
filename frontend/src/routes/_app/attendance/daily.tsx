import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'

import { classesQuery } from '@/features/academics/api'
import { DailyReportPage } from '@/features/attendance/components/daily-report-page'

export const Route = createFileRoute('/_app/attendance/daily')({
  // ?date=YYYY-MM-DD&class_id= (empty = today, every class)
  validateSearch: z.object({
    date: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional()
      .catch(undefined),
    class_id: z.string().uuid().optional().catch(undefined),
  }),
  loader: ({ context: { queryClient } }) => queryClient.prefetchQuery(classesQuery),
  component: DailyReportPage,
})
