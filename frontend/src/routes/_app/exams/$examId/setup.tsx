import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'

import { ExamSetupPage } from '@/features/exams/components/exam-setup'
import { SETUP_STEPS } from '@/features/exams/schemas'
import { requirePermission } from '@/lib/auth/permissions'

export const Route = createFileRoute('/_app/exams/$examId/setup')({
  beforeLoad: ({ context }) => requirePermission(context.me, 'exams:write'),
  // ?step=details|subjects|review (a new exam lands on subjects).
  validateSearch: z.object({ step: z.enum(SETUP_STEPS).catch('subjects').default('subjects') }),
  component: ExamSetupPage,
})
