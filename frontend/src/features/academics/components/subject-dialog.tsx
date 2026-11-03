import { zodResolver } from '@hookform/resolvers/zod'
import { useEffect } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { FormDialog } from '@/components/common/form-dialog'
import { TextField } from '@/components/common/text-field'
import { FieldDescription, FieldError, FieldLegend, FieldSet } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { applyApiErrors } from '@/lib/api/form-errors'
import { localizeDigits } from '@/lib/format/numerals'

import { useSaveSubject, type Subject } from '../api'
import { useAcademicsError } from '../errors'
import { intInput, MARK_PARTS, MARKS_RANGE, subjectSchema, type SubjectValues } from '../schemas'

type Props = { open: boolean; onOpenChange: (open: boolean) => void; subject?: Subject }

const EMPTY: SubjectValues = {
  code: '',
  name: '',
  name_bn: '',
  cq_full_marks: 100,
  cq_pass_marks: 33,
  mcq_full_marks: 0,
  mcq_pass_marks: 0,
  practical_full_marks: 0,
  practical_pass_marks: 0,
}

export function SubjectDialog({ open, onOpenChange, subject }: Props) {
  const { t, i18n } = useTranslation()
  const save = useSaveSubject()
  const errs = useAcademicsError()
  const form = useForm<SubjectValues>({ resolver: zodResolver(subjectSchema), defaultValues: EMPTY })
  const { errors } = form.formState

  useEffect(() => {
    if (!open) return
    if (!subject) return form.reset(EMPTY)
    const { code, name, name_bn, ...rest } = subject
    form.reset({
      code,
      name,
      name_bn,
      cq_full_marks: rest.cq_full_marks,
      cq_pass_marks: rest.cq_pass_marks,
      mcq_full_marks: rest.mcq_full_marks,
      mcq_pass_marks: rest.mcq_pass_marks,
      practical_full_marks: rest.practical_full_marks,
      practical_pass_marks: rest.practical_pass_marks,
    })
  }, [open, subject, form])

  // The total is shown live; the API computes the real one.
  const values = useWatch({ control: form.control })
  const total = MARK_PARTS.reduce((sum, p) => sum + (Number(values[`${p}_full_marks`]) || 0), 0)

  const onSubmit = form.handleSubmit(async (body) => {
    try {
      await save.mutateAsync({ id: subject?.id, body })
      toast.success(t('common.saved'))
      onOpenChange(false)
    } catch (err) {
      applyApiErrors(
        err,
        form.setError,
        ['code', 'name', 'name_bn', ...MARK_PARTS.flatMap((p) => [`${p}_full_marks`, `${p}_pass_marks`] as const)],
        { fieldCodes: errs.fieldCodes, fallback: errs.message(err) },
      )
    }
  })

  const message = (msg?: string) => msg && (i18n.exists(msg) ? String(t(msg as never, MARKS_RANGE as never)) : msg)
  const partErrors = MARK_PARTS.flatMap((p) => {
    const part = t(`academics.subjects.${p}`)
    return [errors[`${p}_full_marks`], errors[`${p}_pass_marks`]]
      .filter((e) => e?.message)
      .map((e) => `${part}: ${message(e?.message)}`)
  })

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={subject ? t('academics.subjects.edit') : t('academics.subjects.add')}
      onSubmit={onSubmit}
      pending={save.isPending}
      error={errors.root?.server?.message}
    >
      <div className="grid gap-4 sm:grid-cols-[8rem_1fr]">
        <TextField
          label={t('academics.subjects.code')}
          autoFocus
          registration={form.register('code')}
          error={errors.code}
        />
        <TextField label={t('academics.subjects.name')} registration={form.register('name')} error={errors.name} />
      </div>
      <TextField
        label={t('academics.subjects.nameBn')}
        lang="bn"
        registration={form.register('name_bn')}
        error={errors.name_bn}
      />

      <FieldSet>
        <FieldLegend variant="label">{t('academics.subjects.marks')}</FieldLegend>
        <FieldDescription>{t('academics.subjects.partsHint')}</FieldDescription>
        {/* A small grid: one row per part, full and pass marks side by side. */}
        <div role="group" className="grid grid-cols-[1fr_6rem_6rem] items-center gap-x-3 gap-y-2 text-sm">
          <span aria-hidden />
          <span className="text-muted-foreground" aria-hidden>
            {t('academics.subjects.full')}
          </span>
          <span className="text-muted-foreground" aria-hidden>
            {t('academics.subjects.pass')}
          </span>
          {MARK_PARTS.map((p) => {
            const part = t(`academics.subjects.${p}`)
            const full = errors[`${p}_full_marks`]
            const pass = errors[`${p}_pass_marks`]
            return (
              <div key={p} className="contents">
                <span className="font-medium">{part}</span>
                <Input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={MARKS_RANGE.max}
                  aria-label={`${part} ${t('academics.subjects.full')}`}
                  aria-invalid={!!full || undefined}
                  {...form.register(`${p}_full_marks`, intInput)}
                />
                <Input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={MARKS_RANGE.max}
                  aria-label={`${part} ${t('academics.subjects.pass')}`}
                  aria-invalid={!!pass || undefined}
                  {...form.register(`${p}_pass_marks`, intInput)}
                />
              </div>
            )
          })}
          <span className="font-medium">{t('academics.subjects.total')}</span>
          <output className="font-semibold tabular-nums" aria-live="polite">
            {localizeDigits(total, i18n.language)}
          </output>
        </div>
        {partErrors.length > 0 && (
          <FieldError>
            <ul className="space-y-1">
              {partErrors.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          </FieldError>
        )}
      </FieldSet>
    </FormDialog>
  )
}
