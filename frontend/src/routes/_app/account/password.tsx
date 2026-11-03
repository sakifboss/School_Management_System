import { createFileRoute } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'

import { PageHeader } from '@/components/common/page-header'
import { ChangePasswordForm } from '@/features/auth/components/change-password-form'

export const Route = createFileRoute('/_app/account/password')({
  component: ChangePasswordPage,
})

function ChangePasswordPage() {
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
