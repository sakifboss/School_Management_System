import { zodResolver } from '@hookform/resolvers/zod'
import { useEffect } from 'react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { FormDialog } from '@/components/common/form-dialog'
import { TextField } from '@/components/common/text-field'
import { isApiError } from '@/lib/api/errors'
import { applyApiErrors } from '@/lib/api/form-errors'

import { useCreateGuardianAccount, type LinkedGuardian } from '../api'
import { useStudentsError } from '../errors'
import { accountSchema, type AccountValues } from '../schemas'

type Props = { open: boolean; onOpenChange: (open: boolean) => void; studentId: string; guardian: LinkedGuardian }

/** Creates a Parents panel login (role "guardian") for one of the student's guardians. */
export function GuardianAccountDialog({ open, onOpenChange, studentId, guardian }: Props) {
  const { t } = useTranslation()
  const create = useCreateGuardianAccount(studentId, guardian.id)
  const errs = useStudentsError()
  const form = useForm<AccountValues>({
    resolver: zodResolver(accountSchema),
    defaultValues: { email: '', password: '' },
  })
  const { errors } = form.formState

  useEffect(() => {
    if (open) form.reset({ email: guardian.email ?? '', password: '' })
  }, [open, guardian, form])

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      await create.mutateAsync({ email: values.email.trim(), password: values.password })
      toast.success(t('students.profile.loginCreated', { email: values.email.trim() }))
      onOpenChange(false)
    } catch (err) {
      // 409 email_taken belongs to the email field; account_exists is form-level.
      if (isApiError(err) && err.code === 'email_taken') {
        form.setError('email', { type: 'server', message: t('students.errors.email_taken') }, { shouldFocus: true })
        return
      }
      applyApiErrors(err, form.setError, ['email', 'password'], { codes: errs.codes, fallback: errs.message(err) })
    }
  })

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('students.profile.loginTitle', { name: guardian.full_name })}
      description={t('students.profile.loginHint')}
      onSubmit={onSubmit}
      pending={create.isPending}
      error={errors.root?.server?.message}
      submitLabel={t('students.profile.createLogin')}
    >
      <TextField
        label={t('auth.email')}
        type="email"
        autoComplete="off"
        autoFocus
        registration={form.register('email')}
        error={errors.email}
      />
      <TextField
        label={t('students.profile.password')}
        type="password"
        autoComplete="new-password"
        hint={t('students.profile.passwordHint')}
        registration={form.register('password')}
        error={errors.password}
      />
    </FormDialog>
  )
}
