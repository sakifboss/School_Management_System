import { zodResolver } from '@hookform/resolvers/zod'
import { useEffect } from 'react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { FormDialog } from '@/components/common/form-dialog'
import { TextField } from '@/components/common/text-field'
import { isApiError } from '@/lib/api/errors'
import { applyApiErrors } from '@/lib/api/form-errors'

import { useCreateStaffAccount, type Staff } from '../api'
import { useStaffError } from '../errors'
import { accountSchema, type AccountValues } from '../schemas'

type Props = { open: boolean; onOpenChange: (open: boolean) => void; staff: Staff }

/**
 * Creates a login for a staff member. The API gives it the role that
 * matches the staff type (teacher, school admin, accountant, librarian).
 */
export function AccountDialog({ open, onOpenChange, staff }: Props) {
  const { t } = useTranslation()
  const create = useCreateStaffAccount(staff.id)
  const errs = useStaffError()
  const form = useForm<AccountValues>({
    resolver: zodResolver(accountSchema),
    defaultValues: { email: '', password: '' },
  })
  const { errors } = form.formState

  useEffect(() => {
    if (open) form.reset({ email: staff.email ?? '', password: '' })
  }, [open, staff, form])

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      await create.mutateAsync({ email: values.email.trim(), password: values.password })
      toast.success(t('staff.account.created', { email: values.email.trim() }))
      onOpenChange(false)
    } catch (err) {
      // 409 email_taken belongs to the email field; account_exists is form-level.
      if (isApiError(err) && err.code === 'email_taken') {
        form.setError('email', { type: 'server', message: t('staff.errors.email_taken') }, { shouldFocus: true })
        return
      }
      applyApiErrors(err, form.setError, ['email', 'password'], { codes: errs.codes, fallback: errs.message(err) })
    }
  })

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('staff.account.title', { name: staff.full_name })}
      description={t('staff.account.hint', { role: t(`staff.types.${staff.staff_type}`) })}
      onSubmit={onSubmit}
      pending={create.isPending}
      error={errors.root?.server?.message}
      submitLabel={t('staff.account.create')}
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
        label={t('staff.account.password')}
        type="password"
        autoComplete="new-password"
        hint={t('staff.account.passwordHint')}
        registration={form.register('password')}
        error={errors.password}
      />
    </FormDialog>
  )
}
