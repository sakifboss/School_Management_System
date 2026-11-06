import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'

import { CollectPage } from '@/features/fees/components/collect-page'

const id = z.string().uuid().optional().catch(undefined)

export const Route = createFileRoute('/_app/fees/')({
  // ?q= (step 1 search) · ?enrollment_id= (step 2–3) · &payment_id= (step 4, the receipt)
  validateSearch: z.object({
    q: z.string().trim().max(100).optional().catch(undefined),
    enrollment_id: id,
    payment_id: id,
  }),
  component: CollectPage,
})
