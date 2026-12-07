import { zodResolver } from '@hookform/resolvers/zod'
import { useEffect } from 'react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { FormDialog } from '@/components/common/form-dialog'
import { SelectField } from '@/components/common/select-field'
import { TextField } from '@/components/common/text-field'
import { applyApiErrors } from '@/lib/api/form-errors'

import { CATEGORIES, useSaveContact, type EmergencyContact } from '../api'
import { useEmergencyError } from '../errors'
import { contactSchema, type ContactValues } from '../schemas'

type Props = { open: boolean; onOpenChange: (open: boolean) => void; contact?: EmergencyContact }

const EMPTY: ContactValues = { name: '', name_bn: '', phone: '', category: 'school', notes: '' }

/** Add or change one of the school's numbers (emergency:write). */
export function ContactDialog({ open, onOpenChange, contact }: Props) {
  const { t } = useTranslation()
  const save = useSaveContact()
  const errs = useEmergencyError()
  const form = useForm<ContactValues>({ resolver: zodResolver(contactSchema), defaultValues: EMPTY })
  const { errors } = form.formState

  useEffect(() => {
    if (!open) return
    form.reset(
      contact
        ? {
            name: contact.name,
            name_bn: contact.name_bn,
            phone: contact.phone,
            category: contact.category,
            notes: contact.notes,
          }
        : EMPTY,
    )
  }, [open, contact, form])

  const onSubmit = form.handleSubmit(async (body) => {
    try {
      await save.mutateAsync({ id: contact?.id, body })
      toast.success(t('common.saved'))
      onOpenChange(false)
    } catch (err) {
      applyApiErrors(err, form.setError, ['name', 'name_bn', 'phone', 'category', 'notes'], {
        codes: errs.codes,
        fallback: errs.message(err),
      })
    }
  })

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={contact ? t('emergency.edit') : t('emergency.add')}
      onSubmit={onSubmit}
      pending={save.isPending}
      error={errors.root?.server?.message}
    >
      <TextField
        label={t('emergency.name')}
        autoFocus
        registration={form.register('name')}
        error={errors.name}
        errorValues={{ max: 100 }}
      />
      <TextField
        label={t('emergency.nameBn')}
        lang="bn"
        registration={form.register('name_bn')}
        error={errors.name_bn}
        errorValues={{ max: 100 }}
      />
      <TextField
        label={t('emergency.phone')}
        type="tel"
        inputMode="tel"
        autoComplete="off"
        hint={t('emergency.phoneHint')}
        registration={form.register('phone')}
        error={errors.phone}
      />
      <SelectField
        label={t('emergency.category')}
        options={CATEGORIES.map((c) => ({ value: c, label: t(`emergency.categories.${c}`) }))}
        error={errors.category}
        {...form.register('category')}
      />
      <TextField
        label={t('emergency.notes')}
        hint={t('emergency.notesHint')}
        registration={form.register('notes')}
        error={errors.notes}
        errorValues={{ max: 300 }}
      />
    </FormDialog>
  )
}
