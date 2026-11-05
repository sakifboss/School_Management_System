import { createFileRoute, Link, notFound } from '@tanstack/react-router'
import { UserX } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { EmptyState } from '@/components/common/empty-state'
import { Button } from '@/components/ui/button'
import { staffQuery } from '@/features/staff/api'
import { StaffProfilePage } from '@/features/staff/components/staff-profile-page'
import { isApiError } from '@/lib/api/errors'

export const Route = createFileRoute('/_app/staff/$staffId')({
  loader: async ({ context, params }) => {
    try {
      await context.queryClient.ensureQueryData(staffQuery(params.staffId))
    } catch (err) {
      if (isApiError(err) && err.status === 404) throw notFound()
      throw err
    }
  },
  notFoundComponent: StaffNotFound,
  component: StaffProfilePage,
})

function StaffNotFound() {
  const { t } = useTranslation()
  return (
    <EmptyState
      icon={UserX}
      title={t('staff.profile.notFound')}
      description={t('staff.profile.notFoundHint')}
      action={
        <Button asChild variant="outline">
          <Link to="/staff">{t('staff.profile.backToList')}</Link>
        </Button>
      }
    />
  )
}
