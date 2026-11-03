import { zodResolver } from '@hookform/resolvers/zod'
import { useEffect } from 'react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { FormDialog } from '@/components/common/form-dialog'
import { TextField } from '@/components/common/text-field'
import { applyApiErrors } from '@/lib/api/form-errors'

import { useSaveYear, type AcademicYear } from '../api'
import { useAcademicsError } from '../errors'
import { yearSchema, type YearValues } from '../schemas'

type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Edit this year; undefined = create. */
  year?: AcademicYear
}

export function YearDialog({ open, onOpenChange, year }: Props) {
  const { t } = useTranslation()
  const save = useSaveYear()
  const errs = useAcademicsError()
  const form = useForm<YearValues>({ resolver: zodResolver(yearSchema) })
  const { errors } = form.formState

  // Fill the form each time the dialog opens (create = empty, edit = the year).
  useEffect(() => {
    if (open)
      form.reset(
        year
          ? { name: year.name, start_date: year.start_date, end_date: year.end_date }
          : { name: '', start_date: '', end_date: '' },
      )
  }, [open, year, form])

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      await save.mutateAsync({ id: year?.id, body: values })
      toast.success(t('common.saved'))
      onOpenChange(false)
    } catch (err) {
      applyApiErrors(err, form.setError, ['name', 'start_date', 'end_date'], {
        fieldCodes: errs.fieldCodes,
        fallback: errs.message(err),
      })
    }
  })

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={year ? t('academics.years.edit') : t('academics.years.add')}
      onSubmit={onSubmit}
      pending={save.isPending}
      error={errors.root?.server?.message}
    >
      <TextField
        label={t('academics.years.name')}
        placeholder={t('academics.years.namePlaceholder')}
        autoFocus
        registration={form.register('name')}
        error={errors.name}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          label={t('academics.years.start')}
          type="date"
          registration={form.register('start_date')}
          error={errors.start_date}
        />
        <TextField
          label={t('academics.years.end')}
          type="date"
          registration={form.register('end_date')}
          error={errors.end_date}
        />
      </div>
    </FormDialog>
  )
}
