import { zodResolver } from '@hookform/resolvers/zod'
import { useQuery } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { FormAlert } from '@/components/common/form-alert'
import { SelectField } from '@/components/common/select-field'
import { TextField } from '@/components/common/text-field'
import { Button } from '@/components/ui/button'
import { FieldGroup } from '@/components/ui/field'
import { classesQuery, yearsQuery } from '@/features/academics/api'
import { applyApiErrors } from '@/lib/api/form-errors'

import { useCreateExam, useUpdateExam, type Exam } from '../api'
import { useExamsError } from '../errors'
import { emptyExam, examSchema, fromExam, toExamDates, type ExamValues } from '../schemas'

const FIELDS = ['class_id', 'name', 'start_date', 'end_date'] as const

type Props = {
  /** Edit this exam's name and dates; without it a new exam is created. */
  exam?: Exam
  defaultClassId?: string
  /** After a successful save. */
  onDone: (exam: Exam) => void
  submitLabel: string
}

/** Wizard step 1: class (new exams only), name and dates. */
export function ExamDetailsForm({ exam, defaultClassId, onDone, submitLabel }: Props) {
  const { t } = useTranslation()
  const classes = useQuery(classesQuery)
  const years = useQuery(yearsQuery)
  const create = useCreateExam()
  const update = useUpdateExam(exam?.id ?? '')
  const errs = useExamsError()
  const form = useForm<ExamValues>({
    resolver: zodResolver(examSchema),
    defaultValues: exam ? fromExam(exam) : emptyExam(defaultClassId),
  })
  const { errors, isSubmitting } = form.formState
  const active = years.data?.find((y) => y.is_active)

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      const saved = exam
        ? await update.mutateAsync(toExamDates(values))
        : await create.mutateAsync({ class_id: values.class_id, ...toExamDates(values) })
      toast.success(exam ? t('common.saved') : t('exams.setup.created', { name: saved.name }))
      onDone(saved)
    } catch (err) {
      applyApiErrors(err, form.setError, FIELDS, { fieldCodes: errs.fieldCodes, fallback: errs.message(err) })
    }
  })

  return (
    <form onSubmit={onSubmit} noValidate className="max-w-xl">
      <FieldGroup>
        {errors.root?.server?.message && <FormAlert>{errors.root.server.message}</FormAlert>}
        {exam ? (
          <p className="text-sm">
            <span className="text-muted-foreground">{t('exams.fields.class')}: </span>
            {exam.class_name}
          </p>
        ) : (
          <SelectField
            label={t('exams.fields.class')}
            placeholder={t('exams.fields.pickClass')}
            options={(classes.data ?? []).map((c) => ({ value: c.id, label: c.name }))}
            hint={
              active ? t('exams.fields.classHint', { year: active.name }) : t('exams.errors.no_active_academic_year')
            }
            error={errors.class_id}
            {...form.register('class_id')}
          />
        )}
        <TextField
          label={t('exams.fields.name')}
          placeholder={t('exams.fields.namePlaceholder')}
          autoFocus={!!exam}
          registration={form.register('name')}
          error={errors.name}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            label={t('exams.fields.startDate')}
            type="date"
            registration={form.register('start_date')}
            error={errors.start_date}
          />
          <TextField
            label={t('exams.fields.endDate')}
            type="date"
            registration={form.register('end_date')}
            error={errors.end_date}
          />
        </div>
        <div>
          <Button type="submit" disabled={isSubmitting}>
            {isSubmitting && <Loader2 className="size-4 animate-spin" aria-hidden />}
            {isSubmitting ? t('common.saving') : submitLabel}
          </Button>
        </div>
      </FieldGroup>
    </form>
  )
}
