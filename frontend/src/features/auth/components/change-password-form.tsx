import { zodResolver } from '@hookform/resolvers/zod'
import { Loader2 } from 'lucide-react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { FormAlert } from '@/components/common/form-alert'
import { TextField } from '@/components/common/text-field'
import { Button } from '@/components/ui/button'
import { FieldGroup } from '@/components/ui/field'
import { fieldErrors } from '@/lib/api/errors'
import { applyApiErrors } from '@/lib/api/form-errors'

import { useChangePassword } from '../api'
import { changeSchema, type ChangeValues } from '../schemas'
import { useGenericError } from './use-generic-error'

export function ChangePasswordForm() {
  const { t } = useTranslation()
  const change = useChangePassword()
  const generic = useGenericError()
  const form = useForm<ChangeValues>({
    resolver: zodResolver(changeSchema),
    defaultValues: { current_password: '', new_password: '', confirm_password: '' },
  })
  const { errors } = form.formState

  const onSubmit = form.handleSubmit(async ({ current_password, new_password }) => {
    try {
      await change.mutateAsync({ current_password, new_password })
      toast.success(t('auth.changeDone'))
      form.reset()
    } catch (err) {
      // The API's 422 for a wrong current password: {"current_password": "is incorrect"}.
      if (fieldErrors(err).current_password) {
        form.setError(
          'current_password',
          { type: 'server', message: t('auth.errors.currentIncorrect') },
          { shouldFocus: true },
        )
        return
      }
      applyApiErrors(err, form.setError, ['current_password', 'new_password'], { fallback: generic(err) })
    }
  })

  return (
    <form onSubmit={onSubmit} noValidate>
      <FieldGroup>
        {errors.root?.server && <FormAlert>{errors.root.server.message}</FormAlert>}
        <TextField
          label={t('auth.currentPassword')}
          type="password"
          autoComplete="current-password"
          registration={form.register('current_password')}
          error={errors.current_password}
        />
        <TextField
          label={t('auth.newPassword')}
          type="password"
          autoComplete="new-password"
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
        <Button type="submit" disabled={change.isPending} className="w-fit">
          {change.isPending && <Loader2 className="size-4 animate-spin" aria-hidden />}
          {t('auth.savePassword')}
        </Button>
      </FieldGroup>
    </form>
  )
}
