import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'

import { classesQuery, yearsQuery } from '@/features/academics/api'
import { PromotePage } from '@/features/students/components/promote-page'
import { requirePermission } from '@/lib/auth/permissions'

const uuid = z.string().uuid().optional().catch(undefined)

export const Route = createFileRoute('/_app/students/promote')({
  beforeLoad: ({ context }) => requirePermission(context.me, 'students:write'),
  // The class section to promote from lives in the URL (?academic_year_id=&class_id=&section_id=).
  validateSearch: z.object({ academic_year_id: uuid, class_id: uuid, section_id: uuid }),
  loader: ({ context: { queryClient } }) =>
    Promise.all([queryClient.prefetchQuery(yearsQuery), queryClient.prefetchQuery(classesQuery)]),
  component: PromotePage,
})
