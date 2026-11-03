import { createFileRoute } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { z } from 'zod'

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { ResetPasswordForm } from '@/features/auth/components/reset-password-form'

// The backend's reset email links here: FRONTEND_URL/reset-password?token=...
export const Route = createFileRoute('/_auth/reset-password')({
  validateSearch: z.object({ token: z.string().max(128).optional().catch(undefined) }),
  component: ResetPasswordPage,
})

function ResetPasswordPage() {
  const { t } = useTranslation()
  const { token } = Route.useSearch()
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h1>{t('auth.resetTitle')}</h1>
        </CardTitle>
        <CardDescription>{t('auth.resetHint')}</CardDescription>
      </CardHeader>
      <CardContent>
        <ResetPasswordForm token={token} />
      </CardContent>
    </Card>
  )
}
