import { zodResolver } from '@hookform/resolvers/zod'
import { Banknote, Loader2 } from 'lucide-react'
import { useMemo } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { FormAlert } from '@/components/common/form-alert'
import { SelectField } from '@/components/common/select-field'
import { TextField } from '@/components/common/text-field'
import { Button } from '@/components/ui/button'
import { FieldGroup } from '@/components/ui/field'
import { fieldErrors, isApiError } from '@/lib/api/errors'
import { formatTaka, parseTaka, takaInput } from '@/lib/format/money'

import { useCollectPayment, type Invoice, type Payment } from '../api'
import { useFeesError } from '../errors'
import { METHODS, paymentSchema, type PaymentValues } from '../schemas'

type Props = {
  invoice: Pick<Invoice, 'id' | 'invoice_no' | 'due_poisha' | 'month'>
  onPaid: (payment: Payment) => void
}

/** Step 3: how much (the full due by default, partial allowed), cash or bank, then the receipt. */
export function PayForm({ invoice, onPaid }: Props) {
  const { t, i18n } = useTranslation()
  const collect = useCollectPayment()
  const errs = useFeesError()
  const schema = useMemo(() => paymentSchema(invoice.due_poisha), [invoice.due_poisha])
  const form = useForm<PaymentValues>({
    resolver: zodResolver(schema),
    defaultValues: { amount: takaInput(invoice.due_poisha), method: 'cash', reference: '', notes: '' },
  })
  const { errors, isSubmitting } = form.formState
  const amount = parseTaka(useWatch({ control: form.control, name: 'amount' }) ?? '')
  const method = useWatch({ control: form.control, name: 'method' })
  const due = formatTaka(invoice.due_poisha, i18n.language)

  const onSubmit = form.handleSubmit(async (v) => {
    try {
      const payment = await collect.mutateAsync({
        invoice_id: invoice.id,
        amount_poisha: parseTaka(v.amount)!,
        method: v.method,
        ...(v.reference ? { reference: v.reference } : {}),
        ...(v.notes ? { notes: v.notes } : {}),
      })
      onPaid(payment)
    } catch (err) {
      const fields = fieldErrors(err)
      if (fields.amount_poisha) form.setError('amount', { type: 'server', message: fields.amount_poisha })
      // The dues refresh and this invoice may leave the list (with this form), so say it in a toast.
      else if (isApiError(err) && err.code === 'invoice_closed') toast.error(errs.message(err))
      else form.setError('root.server', { type: 'server', message: errs.message(err) })
    }
  })

  return (
    <form onSubmit={onSubmit} noValidate aria-label={t('fees.collect.payFor', { invoice: invoice.invoice_no })}>
      <FieldGroup>
        {errors.root?.server?.message && <FormAlert>{errors.root.server.message}</FormAlert>}
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            label={t('fees.collect.amount')}
            inputMode="decimal"
            autoComplete="off"
            hint={t('fees.collect.amountHint', { due })}
            registration={form.register('amount')}
            error={errors.amount}
            errorValues={{ max: due }}
          />
          <SelectField
            label={t('fees.collect.method')}
            options={METHODS.map((m) => ({ value: m, label: t(`fees.method.${m}`) }))}
            {...form.register('method')}
          />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            label={method === 'bank' ? t('fees.collect.referenceBank') : t('fees.collect.reference')}
            maxLength={100}
            registration={form.register('reference')}
            error={errors.reference}
          />
          <TextField
            label={t('fees.collect.notes')}
            maxLength={300}
            registration={form.register('notes')}
            error={errors.notes}
          />
        </div>
        <div>
          <Button type="submit" disabled={isSubmitting}>
            {isSubmitting ? (
              <Loader2 className="size-4 animate-spin" aria-hidden />
            ) : (
              <Banknote className="size-4" aria-hidden />
            )}
            {isSubmitting
              ? t('common.saving')
              : amount && amount > 0
                ? t('fees.collect.collectAmount', { amount: formatTaka(amount, i18n.language) })
                : t('fees.collect.collect')}
          </Button>
        </div>
      </FieldGroup>
    </form>
  )
}
