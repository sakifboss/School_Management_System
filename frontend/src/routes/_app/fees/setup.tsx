import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'

import { SetupPage } from '@/features/fees/components/setup-page'
import { requirePermission } from '@/lib/auth/permissions'

export const Route = createFileRoute('/_app/fees/setup')({
  beforeLoad: ({ context }) => requirePermission(context.me, 'fees:write'),
  // ?class_id= filters the fee structures.
  validateSearch: z.object({ class_id: z.string().uuid().optional().catch(undefined) }),
  component: SetupPage,
})
