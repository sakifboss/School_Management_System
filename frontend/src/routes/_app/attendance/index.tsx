import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'

import { registerQuery } from '@/features/attendance/api'
import { RegisterPage } from '@/features/attendance/components/register-page'

const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .optional()
  .catch(undefined)

export const Route = createFileRoute('/_app/attendance/')({
  // ?section_id=&date=YYYY-MM-DD (empty = the user's default section, today)
  validateSearch: z.object({ section_id: z.string().uuid().optional().catch(undefined), date: day }),
  loaderDeps: ({ search }) => search,
  // The register can only be fetched once both are known; with them in the
  // URL (a link from the daily report) it starts loading before render.
  loader: ({ context: { queryClient }, deps }) =>
    deps.section_id && deps.date ? queryClient.prefetchQuery(registerQuery(deps.section_id, deps.date)) : undefined,
  component: RegisterPage,
})
