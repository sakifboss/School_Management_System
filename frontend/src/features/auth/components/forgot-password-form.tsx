import { zodResolver } from '@hookform/resolvers/zod'
import { Link } from '@tanstack/react-router'
import { Loader2 } from 'lucide-react'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'

import { FormAlert } from '@/components/common/form-alert'
import { TextField } from '@/components/common/text-field'
import { Button } from '@/components/ui/button'
import { FieldGroup } from '@/components/ui/field'
import { applyApiErrors } from '@/lib/api/form-errors'

import { useForgotPassword } from '../api'
import { forgotSchema, type ForgotValues } from '../schemas'
import { useGenericError } from './use-generic-error'

/**
 * The API always answers 202, whether or not the email exists (so nobody
 * can find out who has an account); the page says the same either way.
 */
export function ForgotPasswordForm() {
  const { t } = useTranslation()
  const forgot = useForgotPassword()
  const generic = useGenericError()
  const [sentTo, setSentTo] = useState<string | null>(null)
  const form = useForm<ForgotValues>({ resolver: zodResolver(forgotSchema), defaultValues: { email: '' } })
  const { errors } = form.formState

  const onSubmit = form.handleSubmit(async ({ email }) => {
    try {
      await forgot.mutateAsync(email)
      setSentTo(email)
    } catch (err) {
      applyApiErrors(err, form.setError, ['email'], { fallback: generic(err) })
    }
  })

  const back = (
    <Link to="/login" className="text-center text-sm text-muted-foreground underline-offset-4 hover:underline">
      {t('auth.backToSignIn')}
    </Link>
  )

  if (sentTo) {
    return (
      <FieldGroup>
        <FormAlert variant="success">
          <p className="font-medium">{t('auth.forgotSentTitle')}</p>
          <p>{t('auth.forgotSent', { email: sentTo })}</p>
        </FormAlert>
        {back}
      </FieldGroup>
    )
  }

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
        <Button type="submit" className="w-full" disabled={forgot.isPending}>
          {forgot.isPending && <Loader2 className="size-4 animate-spin" aria-hidden />}
          {t('auth.sendLink')}
        </Button>
        {back}
      </FieldGroup>
    </form>
  )
}
