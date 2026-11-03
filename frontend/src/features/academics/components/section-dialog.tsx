import { zodResolver } from '@hookform/resolvers/zod'
import { useEffect } from 'react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { FormDialog } from '@/components/common/form-dialog'
import { TextField } from '@/components/common/text-field'
import { applyApiErrors } from '@/lib/api/form-errors'

import { useSaveSection, type SchoolClass, type Section } from '../api'
import { useAcademicsError } from '../errors'
import { CAPACITY_RANGE, nullableIntInput, sectionSchema, type SectionValues } from '../schemas'

type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
  klass: SchoolClass | null
  /** Edit this section; undefined = add one to `klass`. */
  section?: Section
}

export function SectionDialog({ open, onOpenChange, klass, section }: Props) {
  const { t } = useTranslation()
  const save = useSaveSection()
  const errs = useAcademicsError()
  const form = useForm<SectionValues>({ resolver: zodResolver(sectionSchema) })
  const { errors } = form.formState

  useEffect(() => {
    if (open) form.reset(section ? { name: section.name, capacity: section.capacity } : { name: '', capacity: null })
  }, [open, section, form])

  const onSubmit = form.handleSubmit(async (values) => {
    if (!klass) return
    try {
      // capacity null = no limit (the API's PUT needs it sent explicitly).
      await save.mutateAsync({
        classId: klass.id,
        id: section?.id,
        body: { name: values.name, capacity: values.capacity },
      })
      toast.success(t('common.saved'))
      onOpenChange(false)
    } catch (err) {
      applyApiErrors(err, form.setError, ['name', 'capacity'], {
        fieldCodes: errs.fieldCodes,
        fallback: errs.message(err),
      })
    }
  })

  const title = section ? t('academics.classes.editSection') : t('academics.classes.addSection')
  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={klass ? `${title}: ${klass.name}` : title}
      onSubmit={onSubmit}
      pending={save.isPending}
      error={errors.root?.server?.message}
    >
      <TextField
        label={t('academics.classes.sectionName')}
        placeholder={t('academics.classes.sectionNamePlaceholder')}
        autoFocus
        registration={form.register('name')}
        error={errors.name}
      />
      <TextField
        label={t('academics.classes.capacity')}
        type="number"
        inputMode="numeric"
        min={CAPACITY_RANGE.min}
        max={CAPACITY_RANGE.max}
        hint={t('academics.classes.capacityHint')}
        registration={form.register('capacity', nullableIntInput)}
        error={errors.capacity}
        errorValues={CAPACITY_RANGE}
      />
    </FormDialog>
  )
}
