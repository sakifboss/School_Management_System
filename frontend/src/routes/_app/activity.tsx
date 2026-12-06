import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'

import { activityQuery, ENTITIES } from '@/features/activity/api'
import { ActivityPage } from '@/features/activity/components/activity-page'
import { requirePermission } from '@/lib/auth/permissions'
import { listSearchSchema } from '@/lib/search'

// /activity?entity=&page=&page_size=: the activity log, read from the audit log (admins).
export const Route = createFileRoute('/_app/activity')({
  beforeLoad: ({ context }) => requirePermission(context.me, 'audit:read'),
  validateSearch: listSearchSchema.omit({ q: true }).extend({
    entity: z.enum(ENTITIES).optional().catch(undefined),
  }),
  loaderDeps: ({ search }) => search,
  // prefetch, not ensure: a failed list shows its error inside the page.
  loader: ({ context: { queryClient }, deps }) => queryClient.prefetchQuery(activityQuery(deps)),
  component: ActivityPage,
})
