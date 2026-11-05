import { zodResolver } from '@hookform/resolvers/zod'
import { useNavigate } from '@tanstack/react-router'
import { useEffect } from 'react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { FormDialog } from '@/components/common/form-dialog'
import { applyApiErrors } from '@/lib/api/form-errors'

import { useCreateStaff, useUpdateStaff, type Staff } from '../api'
import { useStaffError } from '../errors'
import { emptyStaff, fromStaff, staffSchema, toStaffInput, type StaffValues } from '../schemas'
import { StaffFields } from './staff-fields'

const FIELDS = [
  'employee_code',
  'full_name',
  'full_name_bn',
  'staff_type',
  'designation',
  'gender',
  'phone',
  'email',
  'date_of_birth',
  'joining_date',
  'nid',
  'qualification',
  'address',
  'status',
] as const

type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Edit this person; without it the dialog adds a new one. */
  staff?: Staff
}

/** "Add staff" (then opens the new profile) and "Edit details". */
export function StaffFormDialog({ open, onOpenChange, staff }: Props) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const create = useCreateStaff()
  const update = useUpdateStaff(staff?.id ?? '')
  const errs = useStaffError()
  const form = useForm<StaffValues>({ resolver: zodResolver(staffSchema), defaultValues: emptyStaff })
  const { errors } = form.formState
  const pending = create.isPending || update.isPending

  useEffect(() => {
    if (open) form.reset(staff ? fromStaff(staff) : emptyStaff)
  }, [open, staff, form])

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      if (staff) {
        await update.mutateAsync(toStaffInput(values))
        toast.success(t('common.saved'))
        onOpenChange(false)
      } else {
        // A new person is always active (the API's default).
        const { status: _status, ...body } = toStaffInput(values)
        const created = await create.mutateAsync(body)
        toast.success(t('staff.form.added', { name: created.full_name }))
        onOpenChange(false)
        await navigate({ to: '/staff/$staffId', params: { staffId: created.id } })
      }
    } catch (err) {
      applyApiErrors(err, form.setError, FIELDS, {
        fieldCodes: { duplicate: t('staff.errors.duplicate') },
        fallback: errs.message(err),
      })
    }
  })

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={staff ? t('staff.form.editTitle') : t('staff.form.addTitle')}
      onSubmit={onSubmit}
      pending={pending}
      error={errors.root?.server?.message}
      submitLabel={staff ? undefined : t('staff.form.add')}
    >
      <StaffFields register={form.register} errors={errors} showStatus={!!staff} />
    </FormDialog>
  )
}
