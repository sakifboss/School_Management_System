import { zodResolver } from '@hookform/resolvers/zod'
import { useEffect } from 'react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { FormDialog } from '@/components/common/form-dialog'
import { applyApiErrors } from '@/lib/api/form-errors'

import { useUpdateStudent, type Student } from '../api'
import { useStudentsError } from '../errors'
import { fromStudent, studentSchema, toStudentInput, type StudentValues } from '../schemas'
import { StudentFields } from './student-fields'

type Props = { open: boolean; onOpenChange: (open: boolean) => void; student: Student }

const FIELDS = [
  'full_name',
  'full_name_bn',
  'date_of_birth',
  'gender',
  'blood_group',
  'religion',
  'birth_registration_no',
  'phone',
  'email',
  'present_address',
  'permanent_address',
  'admission_date',
  'status',
] as const

export function StudentEditDialog({ open, onOpenChange, student }: Props) {
  const { t } = useTranslation()
  const update = useUpdateStudent(student.id)
  const errs = useStudentsError()
  const form = useForm<StudentValues>({ resolver: zodResolver(studentSchema) })
  const { errors } = form.formState

  useEffect(() => {
    if (open) form.reset(fromStudent(student))
  }, [open, student, form])

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      await update.mutateAsync(toStudentInput(values))
      toast.success(t('common.saved'))
      onOpenChange(false)
    } catch (err) {
      applyApiErrors(err, form.setError, FIELDS, { fallback: errs.message(err) })
    }
  })

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('students.profile.editTitle')}
      onSubmit={onSubmit}
      pending={update.isPending}
      error={errors.root?.server?.message}
    >
      <StudentFields register={(name) => form.register(name)} errors={errors} showStatus />
    </FormDialog>
  )
}
