import { zodResolver } from '@hookform/resolvers/zod'
import { useEffect, useId } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { FormDialog } from '@/components/common/form-dialog'
import { SelectField } from '@/components/common/select-field'
import { TextField } from '@/components/common/text-field'
import { Field, FieldDescription, FieldError, FieldLabel, FieldLegend, FieldSet } from '@/components/ui/field'
import { AUDIENCE_ROLES } from '@/features/notices/schemas'
import { applyApiErrors } from '@/lib/api/form-errors'

import { useSaveEvent, type SchoolEvent } from '../api'
import { CATEGORIES } from '../calendar'
import { useEventsError } from '../errors'
import { emptyEvent, eventSchema, fromEvent, toEventInput, type EventValues } from '../schemas'

const FIELDS = [
  'title',
  'description',
  'category',
  'start_date',
  'end_date',
  'start_time',
  'end_time',
  'location',
  'audience_roles',
] as const

type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** The event to edit; without it a new event is added on `day`. */
  event?: SchoolEvent
  day: string
}

/** Add or edit a calendar event: what, when (all day or a time), where and for whom. */
export function EventFormDialog({ open, onOpenChange, event, day }: Props) {
  const { t, i18n } = useTranslation()
  const descId = useId()
  const save = useSaveEvent()
  const errs = useEventsError()
  const form = useForm<EventValues>({ resolver: zodResolver(eventSchema), defaultValues: emptyEvent(day) })
  const { errors } = form.formState
  const allDay = useWatch({ control: form.control, name: 'all_day' })

  // A form library reset, not React state: the dialog opens with the event (or the clicked day).
  useEffect(() => {
    if (open) form.reset(event ? fromEvent(event) : emptyEvent(day))
  }, [open, event, day, form])

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      await save.mutateAsync({ id: event?.id, body: toEventInput(values) })
      toast.success(event ? t('common.saved') : t('events.form.added'))
      onOpenChange(false)
    } catch (err) {
      applyApiErrors(err, form.setError, FIELDS, { codes: errs.codes, fallback: errs.message(err) })
    }
  })

  const descError = errors.description?.message
  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={event ? t('events.form.editTitle') : t('events.form.addTitle')}
      onSubmit={onSubmit}
      pending={save.isPending}
      error={errors.root?.server?.message}
    >
      <TextField
        label={t('events.form.title')}
        autoFocus
        maxLength={200}
        registration={form.register('title')}
        error={errors.title}
      />
      <SelectField
        label={t('events.form.category')}
        options={CATEGORIES.map((c) => ({ value: c, label: t(`events.categories.${c}`) }))}
        error={errors.category}
        {...form.register('category')}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          label={t('events.form.startDate')}
          type="date"
          registration={form.register('start_date')}
          error={errors.start_date}
        />
        <TextField
          label={t('events.form.endDate')}
          type="date"
          hint={t('events.form.endDateHint')}
          registration={form.register('end_date')}
          error={errors.end_date}
        />
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" className="size-4 accent-primary" {...form.register('all_day')} />
        {t('events.allDay')}
      </label>
      {!allDay && (
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            label={t('events.form.startTime')}
            type="time"
            registration={form.register('start_time')}
            error={errors.start_time}
          />
          <TextField
            label={t('events.form.endTime')}
            type="time"
            registration={form.register('end_time')}
            error={errors.end_time}
          />
        </div>
      )}
      <TextField
        label={t('events.form.location')}
        maxLength={200}
        registration={form.register('location')}
        error={errors.location}
      />
      <Field data-invalid={!!descError || undefined}>
        <FieldLabel htmlFor={descId}>{t('events.form.description')}</FieldLabel>
        <textarea
          id={descId}
          rows={3}
          maxLength={5000}
          aria-invalid={!!descError || undefined}
          className="min-h-20 w-full rounded-lg border border-input bg-transparent px-2.5 py-2 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm dark:bg-input/30"
          {...form.register('description')}
        />
        {descError && <FieldError>{i18n.exists(descError) ? String(t(descError as never)) : descError}</FieldError>}
      </Field>
      <FieldSet>
        <FieldLegend variant="label">{t('events.form.audience')}</FieldLegend>
        <FieldDescription>{t('events.form.audienceHint')}</FieldDescription>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {AUDIENCE_ROLES.map((r) => (
            <label key={r} className="flex items-center gap-2 text-sm">
              <input type="checkbox" value={r} className="size-4 accent-primary" {...form.register('audience_roles')} />
              {t(`notices.roles.${r}`)}
            </label>
          ))}
        </div>
      </FieldSet>
    </FormDialog>
  )
}
