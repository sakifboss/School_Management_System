import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'

import { CATEGORIES, gridRange, monthOf } from '@/features/events/calendar'
import { eventsQuery } from '@/features/events/api'
import { CalendarPage } from '@/features/events/components/calendar-page'
import { requirePermission } from '@/lib/auth/permissions'
import { todayInDhaka } from '@/lib/format/dates'

// /calendar?month=YYYY-MM&category=: the school calendar (everyone with events:read).
// No month = this month in Dhaka; a bad month or category in the URL is dropped.
export const Route = createFileRoute('/_app/calendar')({
  beforeLoad: ({ context }) => requirePermission(context.me, 'events:read'),
  validateSearch: z.object({
    month: z
      .string()
      .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
      .optional()
      .catch(undefined),
    category: z.enum(CATEGORIES).optional().catch(undefined),
  }),
  loaderDeps: ({ search }) => search,
  // prefetch, not ensure: a failed load shows its error inside the page.
  loader: ({ context: { queryClient }, deps }) =>
    queryClient.prefetchQuery(
      eventsQuery({
        ...gridRange(deps.month ?? monthOf(todayInDhaka())),
        ...(deps.category ? { category: deps.category } : {}),
      }),
    ),
  component: CalendarPage,
})
