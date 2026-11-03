import { zodResolver } from '@hookform/resolvers/zod'
import { Link, useNavigate } from '@tanstack/react-router'
import { Loader2 } from 'lucide-react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { FormAlert } from '@/components/common/form-alert'
import { TextField } from '@/components/common/text-field'
import { Button } from '@/components/ui/button'
import { FieldGroup } from '@/components/ui/field'
import { isApiError } from '@/lib/api/errors'
import { applyApiErrors } from '@/lib/api/form-errors'

import { useResetPassword } from '../api'
import { resetSchema, type ResetValues } from '../schemas'
import { useGenericError } from './use-generic-error'

/** The page the backend's reset email links to: /reset-password?token=... */
export function ResetPasswordForm({ token }: { token?: string }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const reset = useResetPassword()
  const generic = useGenericError()
  const form = useForm<ResetValues>({
    resolver: zodResolver(resetSchema),
    defaultValues: { new_password: '', confirm_password: '' },
  })
  const { errors } = form.formState
  const badToken = !token || (isApiError(reset.error) && reset.error.code === 'invalid_reset_token')

  const onSubmit = form.handleSubmit(async ({ new_password }) => {
    if (!token) return
    try {
      await reset.mutateAsync({ token, new_password })
      toast.success(t('auth.resetDone'))
      await navigate({ to: '/login', replace: true })
    } catch (err) {
      if (isApiError(err) && err.code === 'invalid_reset_token') return // shown below
      applyApiErrors(err, form.setError, ['new_password'], { fallback: generic(err) })
    }
  })

  if (badToken) {
    return (
      <FieldGroup>
        <FormAlert>{token ? t('auth.errors.invalidResetToken') : t('auth.resetMissingToken')}</FormAlert>
        <Button asChild className="w-full">
          <Link to="/forgot-password">{t('auth.requestNewLink')}</Link>
        </Button>
      </FieldGroup>
    )
  }

  return (
    <form onSubmit={onSubmit} noValidate>
      <FieldGroup>
        {errors.root?.server && <FormAlert>{errors.root.server.message}</FormAlert>}
        <TextField
          label={t('auth.newPassword')}
          type="password"
          autoComplete="new-password"
          autoFocus
          registration={form.register('new_password')}
          error={errors.new_password}
        />
        <TextField
          label={t('auth.confirmPassword')}
          type="password"
          autoComplete="new-password"
          registration={form.register('confirm_password')}
          error={errors.confirm_password}
        />
        <Button type="submit" className="w-full" disabled={reset.isPending}>
          {reset.isPending && <Loader2 className="size-4 animate-spin" aria-hidden />}
          {t('auth.savePassword')}
        </Button>
      </FieldGroup>
    </form>
  )
}
