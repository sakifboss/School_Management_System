import { zodResolver } from '@hookform/resolvers/zod'
import { useEffect } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { FormDialog } from '@/components/common/form-dialog'
import { TextField } from '@/components/common/text-field'
import { FieldDescription, FieldLegend, FieldSet } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { intInput, MARK_PARTS, MARKS_RANGE } from '@/features/academics/schemas'
import { applyApiErrors } from '@/lib/api/form-errors'
import { localizeDigits } from '@/lib/format/numerals'

import { useUpdateExamSubject, type ExamSubject } from '../api'
import { useExamsError } from '../errors'
import { examSubjectSchema, fromExamSubject, toExamSubjectInput, type ExamSubjectValues } from '../schemas'

const SCHEME = MARK_PARTS.flatMap((p) => [`${p}_full_marks`, `${p}_pass_marks`] as const)
const FIELDS = ['exam_date', ...SCHEME] as const

type Props = {
  examId: string
  subject: ExamSubject | null
  onOpenChange: (open: boolean) => void
}

/** The exam date and marks scheme of one subject (copied from the class when the exam was created). */
export function ExamSubjectDialog({ examId, subject, onOpenChange }: Props) {
  const { t, i18n } = useTranslation()
  const save = useUpdateExamSubject(examId)
  const errs = useExamsError()
  const form = useForm<ExamSubjectValues>({ resolver: zodResolver(examSubjectSchema) })
  const { errors } = form.formState

  useEffect(() => {
    if (subject) form.reset(fromExamSubject(subject))
  }, [subject, form])

  // Shown live while typing; the API's total_full_marks is the real one.
  const values = useWatch({ control: form.control })
  const total = MARK_PARTS.reduce((sum, p) => sum + (Number(values[`${p}_full_marks`]) || 0), 0)

  const onSubmit = form.handleSubmit(async (body) => {
    if (!subject) return
    try {
      await save.mutateAsync({ examSubjectId: subject.id, body: toExamSubjectInput(body) })
      toast.success(t('exams.setup.subjectSaved', { subject: subject.name }))
      onOpenChange(false)
    } catch (err) {
      applyApiErrors(err, form.setError, FIELDS, { fallback: errs.message(err) })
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
      open={!!subject}
      onOpenChange={onOpenChange}
      title={subject ? `${subject.code} · ${subject.name}` : ''}
      description={t('exams.setup.subjectHint')}
      onSubmit={onSubmit}
      pending={save.isPending}
      error={errors.root?.server?.message}
    >
      <TextField
        label={t('exams.fields.examDate')}
        type="date"
        registration={form.register('exam_date')}
        error={errors.exam_date}
      />
      <FieldSet>
        <FieldLegend variant="label">{t('academics.subjects.marks')}</FieldLegend>
        <FieldDescription>{t('academics.subjects.partsHint')}</FieldDescription>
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
            return (
              <div key={p} className="contents">
                <span className="font-medium">{part}</span>
                <Input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={MARKS_RANGE.max}
                  aria-label={`${part} ${t('academics.subjects.full')}`}
                  aria-invalid={!!errors[`${p}_full_marks`] || undefined}
                  {...form.register(`${p}_full_marks`, intInput)}
                />
                <Input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={MARKS_RANGE.max}
                  aria-label={`${part} ${t('academics.subjects.pass')}`}
                  aria-invalid={!!errors[`${p}_pass_marks`] || undefined}
                  {...form.register(`${p}_pass_marks`, intInput)}
                />
              </div>
            )
          })}
        </div>
        {partErrors.length > 0 && (
          <ul role="alert" className="space-y-0.5 text-sm text-destructive">
            {partErrors.map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
        )}
        <p className="text-sm text-muted-foreground">
          {t('academics.subjects.total')}: {localizeDigits(total, i18n.language)}
        </p>
      </FieldSet>
    </FormDialog>
  )
}
