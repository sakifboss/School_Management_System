import { zodResolver } from '@hookform/resolvers/zod'
import { useEffect } from 'react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { FormDialog } from '@/components/common/form-dialog'
import { TextField } from '@/components/common/text-field'
import { applyApiErrors } from '@/lib/api/form-errors'

import { useSaveClass, type SchoolClass } from '../api'
import { useAcademicsError } from '../errors'
import { classSchema, intInput, LEVEL_RANGE, type ClassValues } from '../schemas'

type Props = { open: boolean; onOpenChange: (open: boolean) => void; klass?: SchoolClass; nextLevel: number }

export function ClassDialog({ open, onOpenChange, klass, nextLevel }: Props) {
  const { t } = useTranslation()
  const save = useSaveClass()
  const errs = useAcademicsError()
  const form = useForm<ClassValues>({ resolver: zodResolver(classSchema) })
  const { errors } = form.formState

  useEffect(() => {
    if (open) {
      form.reset(
        klass ? { name: klass.name, numeric_level: klass.numeric_level } : { name: '', numeric_level: nextLevel },
      )
    }
  }, [open, klass, nextLevel, form])

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      await save.mutateAsync({ id: klass?.id, body: values })
      toast.success(t('common.saved'))
      onOpenChange(false)
    } catch (err) {
      applyApiErrors(err, form.setError, ['name', 'numeric_level'], {
        fieldCodes: errs.fieldCodes,
        fallback: errs.message(err),
      })
    }
  })

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={klass ? t('academics.classes.edit') : t('academics.classes.add')}
      onSubmit={onSubmit}
      pending={save.isPending}
      error={errors.root?.server?.message}
    >
      <TextField
        label={t('academics.classes.name')}
        placeholder={t('academics.classes.namePlaceholder')}
        autoFocus
        registration={form.register('name')}
        error={errors.name}
      />
      <TextField
        label={t('academics.classes.level')}
        type="number"
        inputMode="numeric"
        min={LEVEL_RANGE.min}
        max={LEVEL_RANGE.max}
        hint={t('academics.classes.levelHint')}
        registration={form.register('numeric_level', intInput)}
        error={errors.numeric_level}
        errorValues={LEVEL_RANGE}
      />
    </FormDialog>
  )
}
