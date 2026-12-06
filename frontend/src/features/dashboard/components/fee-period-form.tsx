import { zodResolver } from '@hookform/resolvers/zod'
import { useEffect } from 'react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'

import { TextField } from '@/components/common/text-field'
import { Button } from '@/components/ui/button'

import { feePeriodSchema, type FeePeriodValues } from '../schemas'

type Props = {
  /** The period on screen (from the API: this month so far when none is chosen). */
  value: FeePeriodValues
  /** True when the URL holds a chosen period (shows "This month"). */
  custom: boolean
  onApply: (v: FeePeriodValues) => void
  onReset: () => void
}

/** From / to dates for the fee-collection card; the period lives in the URL. */
export function FeePeriodForm({ value, custom, onApply, onReset }: Props) {
  const { t } = useTranslation()
  const form = useForm<FeePeriodValues>({ resolver: zodResolver(feePeriodSchema), defaultValues: value })
  const { errors } = form.formState

  // A form library reset, not React state: follow the period the API answered for.
  const { from, to } = value
  useEffect(() => {
    form.reset({ from, to })
  }, [from, to, form])

  return (
    <form
      noValidate
      onSubmit={form.handleSubmit(onApply)}
      className="flex flex-wrap items-start gap-3"
      aria-label={t('dashboard.period.title')}
    >
      <div className="w-40">
        <TextField
          label={t('dashboard.period.from')}
          type="date"
          registration={form.register('from')}
          error={errors.from}
        />
      </div>
      <div className="w-40">
        <TextField label={t('dashboard.period.to')} type="date" registration={form.register('to')} error={errors.to} />
      </div>
      <div className="flex gap-2 pt-6">
        <Button type="submit" variant="outline">
          {t('dashboard.period.apply')}
        </Button>
        {custom && (
          <Button type="button" variant="ghost" onClick={onReset}>
            {t('dashboard.period.thisMonth')}
          </Button>
        )}
      </div>
    </form>
  )
}
