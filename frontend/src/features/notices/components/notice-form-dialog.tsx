import { zodResolver } from '@hookform/resolvers/zod'
import { useQuery } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { useEffect, useId } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { FormDialog } from '@/components/common/form-dialog'
import { SelectField } from '@/components/common/select-field'
import { TextField } from '@/components/common/text-field'
import { Field, FieldDescription, FieldError, FieldLabel, FieldLegend, FieldSet } from '@/components/ui/field'
import { classesQuery } from '@/features/academics/api'
import { applyApiErrors } from '@/lib/api/form-errors'

import { useSaveNotice, type Notice } from '../api'
import { useNoticesError } from '../errors'
import { AUDIENCE_ROLES, emptyNotice, fromNotice, noticeSchema, toNoticeInput, type NoticeValues } from '../schemas'

const FIELDS = [
  'title',
  'body',
  'audience_roles',
  'class_id',
  'section_id',
  'publish_at',
  'expires_at',
  'is_pinned',
] as const

type Props = { open: boolean; onOpenChange: (open: boolean) => void; notice?: Notice }

/** Write (or edit) a notice: who it's for, which class / section, when it shows. */
export function NoticeFormDialog({ open, onOpenChange, notice }: Props) {
  const { t, i18n } = useTranslation()
  const navigate = useNavigate()
  const bodyId = useId()
  const classes = useQuery(classesQuery)
  const save = useSaveNotice()
  const errs = useNoticesError()
  const form = useForm<NoticeValues>({ resolver: zodResolver(noticeSchema), defaultValues: emptyNotice })
  const { errors } = form.formState
  const classId = useWatch({ control: form.control, name: 'class_id' })
  const klass = classes.data?.find((c) => c.id === classId)

  useEffect(() => {
    if (open) form.reset(notice ? fromNotice(notice) : emptyNotice)
  }, [open, notice, form])

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      const saved = await save.mutateAsync({ id: notice?.id, body: toNoticeInput(values) })
      toast.success(
        saved.state === 'scheduled'
          ? t('notices.form.scheduled')
          : notice
            ? t('common.saved')
            : t('notices.form.published'),
      )
      onOpenChange(false)
      if (!notice) await navigate({ to: '/notices/$noticeId', params: { noticeId: saved.id } })
    } catch (err) {
      applyApiErrors(err, form.setError, FIELDS, { fallback: errs.message(err) })
    }
  })

  const bodyError = errors.body?.message
  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={notice ? t('notices.form.editTitle') : t('notices.form.addTitle')}
      onSubmit={onSubmit}
      pending={save.isPending}
      error={errors.root?.server?.message}
      submitLabel={notice ? undefined : t('notices.form.publish')}
    >
      <TextField
        label={t('notices.form.title')}
        autoFocus
        maxLength={200}
        registration={form.register('title')}
        error={errors.title}
      />
      <Field data-invalid={!!bodyError || undefined}>
        <FieldLabel htmlFor={bodyId}>{t('notices.form.body')}</FieldLabel>
        <textarea
          id={bodyId}
          rows={5}
          maxLength={10000}
          aria-invalid={!!bodyError || undefined}
          className="min-h-28 w-full rounded-lg border border-input bg-transparent px-2.5 py-2 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm dark:bg-input/30"
          {...form.register('body')}
        />
        {bodyError && <FieldError>{i18n.exists(bodyError) ? String(t(bodyError as never)) : bodyError}</FieldError>}
      </Field>

      <FieldSet>
        <FieldLegend variant="label">{t('notices.form.audience')}</FieldLegend>
        <FieldDescription>{t('notices.form.audienceHint')}</FieldDescription>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {AUDIENCE_ROLES.map((r) => (
            <label key={r} className="flex items-center gap-2 text-sm">
              <input type="checkbox" value={r} className="size-4 accent-primary" {...form.register('audience_roles')} />
              {t(`notices.roles.${r}`)}
            </label>
          ))}
        </div>
      </FieldSet>

      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField
          label={t('notices.form.class')}
          placeholder={t('notices.audience.wholeSchool')}
          options={(classes.data ?? []).map((c) => ({ value: c.id, label: c.name }))}
          error={errors.class_id}
          {...form.register('class_id', { onChange: () => form.setValue('section_id', '') })}
        />
        <SelectField
          label={t('notices.form.section')}
          placeholder={t('notices.form.allSections')}
          disabled={!klass}
          options={(klass?.sections ?? []).map((s) => ({ value: s.id, label: s.name }))}
          error={errors.section_id}
          {...form.register('section_id')}
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          label={t('notices.form.publishAt')}
          type="datetime-local"
          hint={notice ? t('notices.form.publishAtKeep') : t('notices.form.publishAtHint')}
          registration={form.register('publish_at')}
          error={errors.publish_at}
        />
        <TextField
          label={t('notices.form.expiresAt')}
          type="datetime-local"
          hint={t('notices.form.expiresAtHint')}
          registration={form.register('expires_at')}
          error={errors.expires_at}
        />
      </div>

      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" className="size-4 accent-primary" {...form.register('is_pinned')} />
        {t('notices.form.pin')}
      </label>
    </FormDialog>
  )
}
