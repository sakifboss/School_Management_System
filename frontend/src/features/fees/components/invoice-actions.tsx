import { zodResolver } from '@hookform/resolvers/zod'
import { Ban, BadgePercent } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { Can } from '@/components/common/can'
import { FormDialog } from '@/components/common/form-dialog'
import { TextField } from '@/components/common/text-field'
import { Button } from '@/components/ui/button'
import { fieldErrors } from '@/lib/api/errors'
import { formatTaka, parseTaka, takaInput } from '@/lib/format/money'

import { useCancelInvoice, useSetDiscount, type Invoice } from '../api'
import { useFeesError } from '../errors'
import { cancelSchema, discountSchema, type CancelValues, type DiscountValues } from '../schemas'

type InvoiceLike = Pick<Invoice, 'id' | 'invoice_no' | 'total_poisha' | 'discount_poisha' | 'paid_poisha' | 'status'>

/** Discount / waiver and cancel buttons for one invoice (fees:waive, audited by the API). */
export function InvoiceActions({ invoice }: { invoice: InvoiceLike }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState<null | 'discount' | 'cancel'>(null)
  if (invoice.status === 'cancelled' || invoice.status === 'paid') return null
  const close = (o: boolean) => {
    if (!o) setOpen(null)
  }
  return (
    <Can permission="fees:waive">
      <span className="flex flex-wrap gap-1">
        <Button
          variant="ghost"
          size="sm"
          aria-label={t('fees.discount.titleOf', { invoice: invoice.invoice_no })}
          onClick={() => setOpen('discount')}
        >
          <BadgePercent className="size-4" aria-hidden />
          {t('fees.discount.button')}
        </Button>
        {invoice.paid_poisha === 0 && (
          <Button
            variant="ghost"
            size="sm"
            className="text-destructive"
            aria-label={t('fees.cancel.titleOf', { invoice: invoice.invoice_no })}
            onClick={() => setOpen('cancel')}
          >
            <Ban className="size-4" aria-hidden />
            {t('fees.cancel.button')}
          </Button>
        )}
      </span>
      <DiscountDialog invoice={invoice} open={open === 'discount'} onOpenChange={close} />
      <CancelDialog invoice={invoice} open={open === 'cancel'} onOpenChange={close} />
    </Can>
  )
}

type DialogProps = { invoice: InvoiceLike; open: boolean; onOpenChange: (open: boolean) => void }

function DiscountDialog({ invoice, open, onOpenChange }: DialogProps) {
  const { t, i18n } = useTranslation()
  const save = useSetDiscount(invoice.id)
  const errs = useFeesError()
  // Discount + paid can't pass the total.
  const max = invoice.total_poisha - invoice.paid_poisha
  const schema = useMemo(() => discountSchema(max), [max])
  const form = useForm<DiscountValues>({ resolver: zodResolver(schema) })
  const { errors } = form.formState

  useEffect(() => {
    if (open) form.reset({ amount: takaInput(invoice.discount_poisha), reason: '' })
  }, [open, invoice.discount_poisha, form])

  const onSubmit = form.handleSubmit(async (v) => {
    try {
      const inv = await save.mutateAsync({ amount_poisha: parseTaka(v.amount)!, reason: v.reason })
      toast.success(
        inv.status === 'waived'
          ? t('fees.discount.waived', { invoice: inv.invoice_no })
          : t('fees.discount.done', { invoice: inv.invoice_no }),
      )
      onOpenChange(false)
    } catch (err) {
      const f = fieldErrors(err)
      if (f.amount_poisha) form.setError('amount', { type: 'server', message: f.amount_poisha })
      else if (f.reason) form.setError('reason', { type: 'server', message: f.reason })
      else form.setError('root.server', { type: 'server', message: errs.message(err) })
    }
  })

  const maxText = formatTaka(max, i18n.language)
  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('fees.discount.titleOf', { invoice: invoice.invoice_no })}
      description={t('fees.discount.hint', { max: maxText })}
      onSubmit={onSubmit}
      pending={save.isPending}
      error={errors.root?.server?.message}
    >
      <TextField
        label={t('fees.discount.amount')}
        inputMode="decimal"
        autoComplete="off"
        registration={form.register('amount')}
        error={errors.amount}
        errorValues={{ max: maxText }}
      />
      <TextField
        label={t('fees.discount.reason')}
        placeholder={t('fees.discount.reasonPlaceholder')}
        registration={form.register('reason')}
        error={errors.reason}
      />
    </FormDialog>
  )
}

function CancelDialog({ invoice, open, onOpenChange }: DialogProps) {
  const { t } = useTranslation()
  const cancel = useCancelInvoice(invoice.id)
  const errs = useFeesError()
  const form = useForm<CancelValues>({ resolver: zodResolver(cancelSchema), defaultValues: { reason: '' } })
  const { errors } = form.formState

  useEffect(() => {
    if (open) form.reset({ reason: '' })
  }, [open, form])

  const onSubmit = form.handleSubmit(async ({ reason }) => {
    try {
      await cancel.mutateAsync(reason)
      toast.success(t('fees.cancel.done', { invoice: invoice.invoice_no }))
      onOpenChange(false)
    } catch (err) {
      const f = fieldErrors(err)
      if (f.reason) form.setError('reason', { type: 'server', message: f.reason })
      else form.setError('root.server', { type: 'server', message: errs.message(err) })
    }
  })

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('fees.cancel.titleOf', { invoice: invoice.invoice_no })}
      description={t('fees.cancel.hint')}
      onSubmit={onSubmit}
      pending={cancel.isPending}
      error={errors.root?.server?.message}
      submitLabel={t('fees.cancel.confirm')}
    >
      <TextField
        label={t('fees.discount.reason')}
        placeholder={t('fees.cancel.reasonPlaceholder')}
        registration={form.register('reason')}
        error={errors.reason}
      />
    </FormDialog>
  )
}
