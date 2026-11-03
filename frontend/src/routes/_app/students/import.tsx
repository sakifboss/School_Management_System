import { createFileRoute } from '@tanstack/react-router'

import { yearsQuery } from '@/features/academics/api'
import { ImportPage } from '@/features/students/components/import-page'
import { requirePermission } from '@/lib/auth/permissions'

export const Route = createFileRoute('/_app/students/import')({
  beforeLoad: ({ context }) => requirePermission(context.me, 'students:write'),
  loader: ({ context }) => context.queryClient.prefetchQuery(yearsQuery),
  component: ImportPage,
})
