import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'

import { NoticesPage } from '@/features/notices/components/notices-page'
import { listSearchSchema } from '@/lib/search'

export const Route = createFileRoute('/_app/notices/')({
  // ?state=scheduled|active|expired (managers) &page=&page_size=
  validateSearch: listSearchSchema.omit({ q: true }).extend({
    state: z.enum(['scheduled', 'active', 'expired']).optional().catch(undefined),
  }),
  component: NoticesPage,
})
