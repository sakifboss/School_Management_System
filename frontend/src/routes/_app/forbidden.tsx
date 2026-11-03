import { createFileRoute, Link } from '@tanstack/react-router'
import { ShieldX } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { EmptyState } from '@/components/common/empty-state'
import { Button } from '@/components/ui/button'

// requirePermission() in a route's beforeLoad sends users here.
export const Route = createFileRoute('/_app/forbidden')({
  component: ForbiddenPage,
})

function ForbiddenPage() {
  const { t } = useTranslation()
  return (
    <EmptyState
      icon={ShieldX}
      title={t('errors.forbiddenTitle')}
      description={t('errors.forbiddenHint')}
      action={
        <Button asChild variant="outline">
          <Link to="/">{t('errors.goHome')}</Link>
        </Button>
      }
    />
  )
}
