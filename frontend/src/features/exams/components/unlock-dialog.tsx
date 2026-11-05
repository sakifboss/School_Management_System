import { zodResolver } from '@hookform/resolvers/zod'
import { useEffect, useId } from 'react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { FormDialog } from '@/components/common/form-dialog'
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field'
import { applyApiErrors } from '@/lib/api/form-errors'

import { useUnlockExam, type Exam } from '../api'
import { useExamsError } from '../errors'
import { unlockSchema, type UnlockValues } from '../schemas'

type Props = { exam: Exam; open: boolean; onOpenChange: (open: boolean) => void }

/**
 * Reopens a published exam for corrections. The reason goes into the audit
 * log; results are removed until the next publish.
 */
export function UnlockDialog({ exam, open, onOpenChange }: Props) {
  const { t, i18n } = useTranslation()
  const id = useId()
  const unlock = useUnlockExam(exam.id)
  const errs = useExamsError()
  const form = useForm<UnlockValues>({ resolver: zodResolver(unlockSchema), defaultValues: { reason: '' } })
  const { errors } = form.formState

  useEffect(() => {
    if (open) form.reset({ reason: '' })
  }, [open, form])

  const onSubmit = form.handleSubmit(async ({ reason }) => {
    try {
      await unlock.mutateAsync(reason)
      toast.success(t('exams.unlock.done', { name: exam.name }))
      onOpenChange(false)
    } catch (err) {
      applyApiErrors(err, form.setError, ['reason'], { fallback: errs.message(err) })
    }
  })

  const message = errors.reason?.message
  const hintId = `${id}-hint`
  const errorId = `${id}-error`
  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('exams.unlock.title', { name: exam.name })}
      description={t('exams.unlock.hint')}
      onSubmit={onSubmit}
      pending={unlock.isPending}
      error={errors.root?.server?.message}
      submitLabel={t('exams.unlock.confirm')}
    >
      <Field data-invalid={!!message || undefined}>
        <FieldLabel htmlFor={id}>{t('exams.unlock.reason')}</FieldLabel>
        <textarea
          id={id}
          rows={3}
          maxLength={500}
          aria-invalid={!!message || undefined}
          aria-describedby={message ? `${hintId} ${errorId}` : hintId}
          className="min-h-20 w-full rounded-lg border border-input bg-transparent px-2.5 py-2 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 md:text-sm dark:bg-input/30"
          {...form.register('reason')}
        />
        <FieldDescription id={hintId}>{t('exams.unlock.reasonHint')}</FieldDescription>
        {message && (
          <FieldError id={errorId} role="alert">
            {i18n.exists(message) ? String(t(message as never)) : message}
          </FieldError>
        )}
      </Field>
    </FormDialog>
  )
}
