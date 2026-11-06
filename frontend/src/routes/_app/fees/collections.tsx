import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'

import { CollectionsPage } from '@/features/fees/components/collections-page'

const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .optional()
  .catch(undefined)

export const Route = createFileRoute('/_app/fees/collections')({
  // ?from=&to= (Dhaka days; both default to today)
  validateSearch: z.object({ from: day, to: day }),
  component: CollectionsPage,
})
