import { useQuery } from '@tanstack/react-query'
import { CircleCheck } from 'lucide-react'
import { useEffect, useRef, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { DateText } from '@/components/common/date-text'
import { ErrorState } from '@/components/common/error-state'
import { MoneyText } from '@/components/common/money-text'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'

import { invoiceQuery, paymentQuery } from '../api'
import { useFeesError } from '../errors'
import { InvoiceStatusBadge, ReceiptButton } from './fee-bits'

/** Step 4: the receipt of a payment just taken (or reopened from the URL), with its PDF. */
export function ReceiptCard({ paymentId, onDone }: { paymentId: string; onDone: () => void }) {
  const { t } = useTranslation()
  const payment = useQuery(paymentQuery(paymentId))
  const invoice = useQuery({ ...invoiceQuery(payment.data?.invoice_id ?? ''), enabled: !!payment.data })
  const errs = useFeesError()
  const heading = useRef<HTMLHeadingElement>(null)

  // Move focus to the receipt so keyboard and screen-reader users land on it.
  useEffect(() => {
    if (payment.data) heading.current?.focus()
  }, [payment.data])

  if (payment.error)
    return <ErrorState description={errs.message(payment.error)} onRetry={() => void payment.refetch()} />
  if (payment.isPending) return <Skeleton className="h-48 w-full rounded-lg" aria-busy="true" />
  const p = payment.data
  const rows: [string, ReactNode][] = [
    [
      t('fees.receipt.no'),
      <span key="r" className="font-mono">
        {p.receipt_no}
      </span>,
    ],
    [
      t('fees.receipt.invoice'),
      <span key="i" className="font-mono">
        {p.invoice_no}
      </span>,
    ],
    [t('fees.receipt.amount'), <MoneyText key="a" poisha={p.amount_poisha} className="font-semibold" />],
    [t('fees.collect.method'), t(`fees.method.${p.method}`)],
    [t('fees.receipt.paidAt'), <DateText key="d" value={p.paid_at} variant="datetime" />],
  ]
  if (p.reference) rows.push([t('fees.collect.reference'), p.reference])

  return (
    <Card className="border-emerald-300 dark:border-emerald-500/40">
      <CardContent className="space-y-4">
        <h3 ref={heading} tabIndex={-1} className="flex items-center gap-2 text-lg font-semibold outline-none">
          <CircleCheck className="size-5 text-emerald-600" aria-hidden />
          {t('fees.receipt.title')}
        </h3>
        <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-3">
          {rows.map(([label, value]) => (
            <div key={label}>
              <dt className="text-xs text-muted-foreground">{label}</dt>
              <dd className="text-sm">{value}</dd>
            </div>
          ))}
          {invoice.data && (
            <div>
              <dt className="text-xs text-muted-foreground">{t('fees.receipt.dueNow')}</dt>
              <dd className="flex items-center gap-2 text-sm">
                <MoneyText poisha={invoice.data.due_poisha} />
                <InvoiceStatusBadge status={invoice.data.status} />
              </dd>
            </div>
          )}
        </dl>
        <div className="flex flex-wrap gap-2">
          <ReceiptButton paymentId={p.id} />
          <Button variant="ghost" onClick={onDone}>
            {t('fees.receipt.another')}
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}
