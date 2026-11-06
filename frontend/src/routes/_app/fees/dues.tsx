import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'

import { duesQuery } from '@/features/fees/api'
import { DuesPage } from '@/features/fees/components/dues-page'
import { listSearchSchema } from '@/lib/search'

const id = z.string().uuid().optional().catch(undefined)

export const Route = createFileRoute('/_app/fees/dues')({
  // ?month=YYYY-MM&class_id=&section_id=&page=&page_size= (no month = all months)
  validateSearch: listSearchSchema.omit({ q: true }).extend({
    month: z
      .string()
      .regex(/^\d{4}-\d{2}$/)
      .optional()
      .catch(undefined),
    class_id: id,
    section_id: id,
  }),
  loaderDeps: ({ search }) => search,
  // prefetch, not ensure: a failed list shows its error inside the page.
  loader: ({ context: { queryClient }, deps }) => queryClient.prefetchQuery(duesQuery(deps)),
  component: DuesPage,
})
