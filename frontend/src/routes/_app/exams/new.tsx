import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'

import { NewExamPage } from '@/features/exams/components/exam-setup'
import { requirePermission } from '@/lib/auth/permissions'

export const Route = createFileRoute('/_app/exams/new')({
  beforeLoad: ({ context }) => requirePermission(context.me, 'exams:write'),
  // ?class_id= preselects the class (from a filtered exam list).
  validateSearch: z.object({ class_id: z.string().uuid().optional().catch(undefined) }),
  component: NewExamPage,
})
