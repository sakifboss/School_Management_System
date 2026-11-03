import { createFileRoute } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'

import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'

export const Route = createFileRoute('/_auth/login')({
  component: LoginPage,
})

// Only the layout for now: the sign-in form, token handling and /me come in WEB 1.
function LoginPage() {
  const { t } = useTranslation()
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h1>{t('auth.signIn')}</h1>
        </CardTitle>
        <CardDescription>{t('auth.signInHint')}</CardDescription>
      </CardHeader>
    </Card>
  )
}
