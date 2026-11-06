import { useMutation, useQuery } from '@tanstack/react-query'
import { FileDown, Loader2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { DateText } from '@/components/common/date-text'
import { ErrorState } from '@/components/common/error-state'
import { MoneyText } from '@/components/common/money-text'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { localizeDigits } from '@/lib/format/numerals'
import { cn } from '@/lib/utils'

import { downloadReceiptPdf, invoiceQuery, type FeeStudent, type InvoiceStatus } from '../api'
import { useFeesError } from '../errors'

const STATUS_STYLE: Record<InvoiceStatus, string> = {
  unpaid: 'bg-red-100 text-red-900 dark:bg-red-500/15 dark:text-red-200',
  partial: 'bg-amber-100 text-amber-900 dark:bg-amber-500/15 dark:text-amber-200',
  paid: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-500/15 dark:text-emerald-200',
  waived: 'bg-sky-100 text-sky-900 dark:bg-sky-500/15 dark:text-sky-200',
  cancelled: '',
}

export function InvoiceStatusBadge({ status }: { status: InvoiceStatus }) {
  const { t } = useTranslation()
  return (
    <Badge variant={status === 'cancelled' ? 'outline' : 'default'} className={cn(STATUS_STYLE[status])}>
      {t(`fees.status.${status}`)}
    </Badge>
  )
}

/** "Rafiq Islam · Class 6 · A · Roll 1" with the Bangla name and student ID. */
export function StudentLine({ student: s }: { student: FeeStudent }) {
  const { t, i18n } = useTranslation()
  return (
    <span className="flex flex-col">
      <span className="font-medium">{s.full_name}</span>
      <span className="text-xs text-muted-foreground">
        {s.full_name_bn && <span lang="bn">{s.full_name_bn} · </span>}
        <span className="font-mono">{s.student_code}</span> · {s.class_name} · {s.section_name} ·{' '}
        {t('students.list.rollShort', { roll: localizeDigits(s.roll, i18n.language) })}
      </span>
    </span>
  )
}

/** Downloads a money receipt PDF rendered by the API (filename from the API). */
export function ReceiptButton({ paymentId, label, compact }: { paymentId: string; label?: string; compact?: boolean }) {
  const { t } = useTranslation()
  const errs = useFeesError()
  const download = useMutation({
    mutationFn: () => downloadReceiptPdf(paymentId),
    onError: (err) => toast.error(errs.message(err)),
  })
  const icon = download.isPending ? (
    <Loader2 className="size-4 animate-spin" aria-hidden />
  ) : (
    <FileDown className="size-4" aria-hidden />
  )
  return (
    <Button
      variant={compact ? 'ghost' : 'outline'}
      size={compact ? 'sm' : 'default'}
      aria-label={compact ? (label ?? t('fees.receipt.pdf')) : undefined}
      disabled={download.isPending}
      onClick={() => download.mutate()}
    >
      {icon}
      {compact ? t('fees.receipt.pdfShort') : t('fees.receipt.pdf')}
    </Button>
  )
}

/** An invoice's lines and payments (loaded when shown: lists don't carry them). */
export function InvoiceDetails({ invoiceId }: { invoiceId: string }) {
  const { t } = useTranslation()
  const invoice = useQuery(invoiceQuery(invoiceId))
  const errs = useFeesError()
  if (invoice.error)
    return <ErrorState description={errs.message(invoice.error)} onRetry={() => void invoice.refetch()} />
  if (invoice.isPending) return <Skeleton className="h-20 w-full" aria-busy="true" />
  const inv = invoice.data
  return (
    <div className="grid gap-4 text-sm sm:grid-cols-2">
      <div>
        <h4 className="mb-1 text-xs font-medium text-muted-foreground">{t('fees.invoice.items')}</h4>
        <ul className="space-y-0.5">
          {inv.items.map((it) => (
            <li key={`${it.fee_head_id}:${it.description}`} className="flex justify-between gap-4">
              <span>{it.description}</span>
              <MoneyText poisha={it.amount_poisha} />
            </li>
          ))}
        </ul>
        <p className="mt-1 text-xs text-muted-foreground">
          {t('fees.invoice.dueDate')} <DateText value={inv.due_date} />
        </p>
      </div>
      <div>
        <h4 className="mb-1 text-xs font-medium text-muted-foreground">{t('fees.invoice.payments')}</h4>
        {inv.payments.length === 0 ? (
          <p className="text-muted-foreground">{t('fees.invoice.noPayments')}</p>
        ) : (
          <ul className="space-y-1">
            {inv.payments.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  <span className="font-mono text-xs">{p.receipt_no}</span> · <DateText value={p.paid_at} /> ·{' '}
                  {t(`fees.method.${p.method}`)}
                </span>
                <span className="flex items-center gap-1">
                  <MoneyText poisha={p.amount_poisha} />
                  <ReceiptButton compact paymentId={p.id} label={t('fees.receipt.pdfOf', { receipt: p.receipt_no })} />
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}

/** A row of money figures from the API (billed / discount / paid / due). */
export function MoneyStats({ items }: { items: [label: string, poisha: number, tone?: 'due'][] }) {
  return (
    <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      {items.map(([label, poisha, tone]) => (
        <div key={label} className="rounded-lg border p-3">
          <dt className="text-xs text-muted-foreground">{label}</dt>
          <dd className={cn('text-lg font-semibold', tone === 'due' && poisha > 0 && 'text-destructive')}>
            <MoneyText poisha={poisha} />
          </dd>
        </div>
      ))}
    </dl>
  )
}
