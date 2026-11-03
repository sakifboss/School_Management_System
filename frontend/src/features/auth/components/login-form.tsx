import { zodResolver } from '@hookform/resolvers/zod'
import { Link, useNavigate } from '@tanstack/react-router'
import { Loader2 } from 'lucide-react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'

import { FormAlert } from '@/components/common/form-alert'
import { TextField } from '@/components/common/text-field'
import { Button } from '@/components/ui/button'
import { FieldGroup } from '@/components/ui/field'
import { applyApiErrors } from '@/lib/api/form-errors'
import { safeRedirect } from '@/lib/auth/permissions'

import { useLogin } from '../api'
import { loginSchema, type LoginValues } from '../schemas'
import { useGenericError } from './use-generic-error'

export function LoginForm({ redirectTo }: { redirectTo?: string }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const login = useLogin()
  const generic = useGenericError()
  const form = useForm<LoginValues>({ resolver: zodResolver(loginSchema), defaultValues: { email: '', password: '' } })
  const { errors } = form.formState

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      await login.mutateAsync(values)
      // safeRedirect: only our own pages, never an external URL.
      await navigate({ href: safeRedirect(redirectTo), replace: true })
    } catch (err) {
      applyApiErrors(err, form.setError, ['email', 'password'], {
        codes: {
          invalid_credentials: t('auth.errors.invalidCredentials'),
          account_disabled: t('auth.errors.accountDisabled'),
        },
        fallback: generic(err),
      })
    }
  })

  return (
    <form onSubmit={onSubmit} noValidate>
      <FieldGroup>
        {errors.root?.server && <FormAlert>{errors.root.server.message}</FormAlert>}
        <TextField
          label={t('auth.email')}
          type="email"
          autoComplete="username"
          inputMode="email"
          autoFocus
          registration={form.register('email')}
          error={errors.email}
        />
        <TextField
          label={t('auth.password')}
          type="password"
          autoComplete="current-password"
          registration={form.register('password')}
          error={errors.password}
        />
        <Button type="submit" className="w-full" disabled={login.isPending}>
          {login.isPending && <Loader2 className="size-4 animate-spin" aria-hidden />}
          {login.isPending ? t('auth.signingIn') : t('auth.signIn')}
        </Button>
        <Link
          to="/forgot-password"
          className="text-center text-sm text-muted-foreground underline-offset-4 hover:underline"
        >
          {t('auth.forgotLink')}
        </Link>
      </FieldGroup>
    </form>
  )
}
