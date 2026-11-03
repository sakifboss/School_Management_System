import { createFileRoute } from '@tanstack/react-router'
import { House } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { EmptyState } from '@/components/common/empty-state'

export const Route = createFileRoute('/_portal/portal')({
  component: PortalHome,
})

// The guardian / student portal is built in WEB 10.
function PortalHome() {
  const { t } = useTranslation()
  return (
    <>
      <h1 className="text-xl font-semibold">{t('portal.title')}</h1>
      <EmptyState icon={House} title={t('portal.emptyTitle')} description={t('portal.emptyHint')} />
    </>
  )
}
