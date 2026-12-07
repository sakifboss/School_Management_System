import { createFileRoute } from '@tanstack/react-router'
import { House } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { z } from 'zod'

import { EmptyState } from '@/components/common/empty-state'
import { isParentPanel } from '@/components/layout/nav'
import { EmergencyCard } from '@/features/emergency/components/emergency-card'
import { parentDashboardQuery } from '@/features/parent/api'
import { ParentDashboardView } from '@/features/parent/components/parent-dashboard'
import { studentSearch } from '@/features/parent/search'

// /portal?student=: a guardian's dashboard (the chosen child, default the
// first); students keep the placeholder until the Student panel web phase.
export const Route = createFileRoute('/_portal/portal/')({
  validateSearch: z.object({ student: studentSearch }),
  loaderDeps: ({ search }) => search,
  // prefetch, not ensure: a failed load shows its error inside the page.
  loader: ({ context: { queryClient, me }, deps }) =>
    isParentPanel(me) ? queryClient.prefetchQuery(parentDashboardQuery(deps.student)) : undefined,
  component: PortalHome,
})

function PortalHome() {
  const { t } = useTranslation()
  const { me } = Route.useRouteContext()
  return (
    <div className="space-y-6">
      {isParentPanel(me) ? (
        <ParentDashboardView />
      ) : (
        <>
          <h1 className="text-xl font-semibold">{t('portal.title')}</h1>
          <EmptyState icon={House} title={t('portal.emptyTitle')} description={t('portal.emptyHint')} />
        </>
      )}
      <EmergencyCard />
    </div>
  )
}
