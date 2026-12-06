import { createFileRoute } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'

import { PageHeader } from '@/components/common/page-header'
import { ChangePasswordForm } from '@/features/auth/components/change-password-form'

// /portal/password: "Settings" in the portal menu (change password).
export const Route = createFileRoute('/_portal/portal/password')({
  component: PortalPasswordPage,
})

function PortalPasswordPage() {
  const { t } = useTranslation()
  return (
    <>
      <PageHeader title={t('auth.changeTitle')} description={t('auth.changeHint')} />
      <div className="max-w-md">
        <ChangePasswordForm />
      </div>
    </>
  )
}
