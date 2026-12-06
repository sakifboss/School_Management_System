import { createFileRoute } from '@tanstack/react-router'

import { MyProfilePage } from '@/features/staff/components/my-profile-page'
import { myStaffQuery } from '@/features/staff/my-sections'

// Any signed-in dashboard user may open it; a login without a staff record sees an empty state.
export const Route = createFileRoute('/_app/profile')({
  loader: ({ context: { queryClient } }) => queryClient.prefetchQuery(myStaffQuery),
  component: MyProfilePage,
})
