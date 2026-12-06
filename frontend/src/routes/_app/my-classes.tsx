import { createFileRoute } from '@tanstack/react-router'

import { MyClassesPage } from '@/features/staff/components/my-classes-page'
import { myStaffQuery } from '@/features/staff/my-sections'

// Any staff login: the page lists only the caller's own duties (from GET /staff/me).
export const Route = createFileRoute('/_app/my-classes')({
  loader: ({ context: { queryClient } }) => queryClient.prefetchQuery(myStaffQuery),
  component: MyClassesPage,
})
