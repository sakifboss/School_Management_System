import { createFileRoute } from '@tanstack/react-router'
import { LayoutDashboard } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { EmptyState } from '@/components/common/empty-state'
import { PageHeader } from '@/components/common/page-header'

export const Route = createFileRoute('/_app/')({
  component: DashboardPage,
})

// The role dashboards (GET /dashboard/admin|teacher|accountant) are built in WEB 8.
function DashboardPage() {
  const { t } = useTranslation()
  return (
    <>
      <PageHeader title={t('dashboard.title')} description={t('dashboard.description')} />
      <EmptyState icon={LayoutDashboard} title={t('dashboard.emptyTitle')} description={t('dashboard.emptyHint')} />
    </>
  )
}
