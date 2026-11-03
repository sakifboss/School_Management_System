import { createFileRoute, redirect } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { z } from 'zod'

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { LoginForm } from '@/features/auth/components/login-form'
import { safeRedirect } from '@/lib/auth/permissions'

export const Route = createFileRoute('/_auth/login')({
  // ?redirect=/students?page=2 — where to go after signing in.
  validateSearch: z.object({ redirect: z.string().optional().catch(undefined) }),
  // Already signed in (e.g. after the login itself re-runs the guards):
  // go on to the page they wanted.
  beforeLoad: ({ context, search }) => {
    if (context.me) throw redirect({ href: safeRedirect(search.redirect), replace: true })
  },
  component: LoginPage,
})

function LoginPage() {
  const { t } = useTranslation()
  const { redirect: redirectTo } = Route.useSearch()
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h1>{t('auth.signIn')}</h1>
        </CardTitle>
        <CardDescription>{t('auth.signInHint')}</CardDescription>
      </CardHeader>
      <CardContent>
        <LoginForm redirectTo={redirectTo} />
      </CardContent>
    </Card>
  )
}
