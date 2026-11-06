import { useMutation, useQuery } from '@tanstack/react-query'
import { getRouteApi } from '@tanstack/react-router'
import { FileSpreadsheet, Loader2, Receipt } from 'lucide-react'
import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { DateText } from '@/components/common/date-text'
import { EmptyState } from '@/components/common/empty-state'
import { ErrorState } from '@/components/common/error-state'
import { MoneyText } from '@/components/common/money-text'
import { Button } from '@/components/ui/button'
import { Field, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { todayInDhaka } from '@/lib/format/dates'
import { localizeDigits } from '@/lib/format/numerals'

import { collectionsQuery, downloadCollectionsCsv } from '../api'
import { useFeesError } from '../errors'
import { METHODS } from '../schemas'
import { ReceiptButton, StudentLine } from './fee-bits'

const route = getRouteApi('/_app/fees/collections')

/** /fees/collections?from=&to=: money taken in a date range (Dhaka days), as the API adds it up. */
export function CollectionsPage() {
  const { t, i18n } = useTranslation()
  const n = (v: number) => localizeDigits(v, i18n.language)
  const search = route.useSearch()
  const navigate = route.useNavigate()
  const today = todayInDhaka()
  const from = search.from ?? today
  // "to" before "from" (e.g. after moving "from" later) shows just that one day.
  const wantedTo = search.to ?? today
  const to = wantedTo < from ? from : wantedTo
  const report = useQuery(collectionsQuery(from, to))
  const errs = useFeesError()
  const set = (patch: { from?: string; to?: string }) => void navigate({ to: '.', search: { from, to, ...patch } })
  const csv = useMutation({
    mutationFn: () => downloadCollectionsCsv(from, to),
    onError: (err) => toast.error(errs.message(err)),
  })

  return (
    <>
      <div className="flex flex-wrap items-end gap-3">
        <DateInput label={t('fees.collections.from')} value={from} max={today} onChange={(v) => set({ from: v })} />
        <DateInput label={t('fees.collections.to')} value={to} max={today} onChange={(v) => set({ to: v })} />
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => set({ from: today, to: today })}>
            {t('fees.collections.today')}
          </Button>
          <Button variant="outline" onClick={() => set({ from: `${today.slice(0, 8)}01`, to: today })}>
            {t('fees.collections.thisMonth')}
          </Button>
        </div>
        <Button className="sm:ml-auto" disabled={csv.isPending} onClick={() => csv.mutate()}>
          {csv.isPending ? (
            <Loader2 className="size-4 animate-spin" aria-hidden />
          ) : (
            <FileSpreadsheet className="size-4" aria-hidden />
          )}
          {t('fees.collections.download')}
        </Button>
      </div>

      {report.error ? (
        <ErrorState description={errs.message(report.error)} onRetry={() => void report.refetch()} />
      ) : report.isPending ? (
        <Skeleton className="h-72 w-full rounded-lg" aria-busy="true" />
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4" aria-label={t('fees.collections.summary')}>
            <div className="rounded-lg border p-3">
              <dt className="text-xs text-muted-foreground">{t('fees.collections.total')}</dt>
              <dd className="text-lg font-semibold">
                <MoneyText poisha={report.data.amount_poisha} />
              </dd>
            </div>
            <div className="rounded-lg border p-3">
              <dt className="text-xs text-muted-foreground">{t('fees.collections.count')}</dt>
              <dd className="text-lg font-semibold tabular-nums">{n(report.data.count)}</dd>
            </div>
            {METHODS.map((m) => (
              <div key={m} className="rounded-lg border p-3">
                <dt className="text-xs text-muted-foreground">{t(`fees.method.${m}`)}</dt>
                <dd className="text-lg font-semibold">
                  <MoneyText poisha={report.data.by_method[m] ?? 0} />
                </dd>
              </div>
            ))}
          </dl>

          {report.data.count === 0 ? (
            <EmptyState
              icon={Receipt}
              title={t('fees.collections.emptyTitle')}
              description={t('fees.collections.empty')}
            />
          ) : (
            <>
              {report.data.by_day.length > 1 && (
                <div className="overflow-x-auto rounded-lg border">
                  <Table aria-label={t('fees.collections.byDay')}>
                    <TableHeader>
                      <TableRow className="bg-muted/50">
                        <TableHead>{t('fees.collections.day')}</TableHead>
                        <TableHead className="text-right">{t('fees.collections.count')}</TableHead>
                        <TableHead className="text-right">{t('fees.collections.amount')}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {report.data.by_day.map((d) => (
                        <TableRow key={d.date}>
                          <TableCell>
                            <DateText value={d.date} />
                          </TableCell>
                          <TableCell className="text-right tabular-nums">{n(d.count)}</TableCell>
                          <TableCell className="text-right">
                            <MoneyText poisha={d.amount_poisha} />
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
              <div className="overflow-x-auto rounded-lg border">
                <Table aria-label={t('fees.collections.payments')}>
                  <TableHeader>
                    <TableRow className="bg-muted/50">
                      <TableHead>{t('fees.receipt.no')}</TableHead>
                      <TableHead>{t('fees.invoice.student')}</TableHead>
                      <TableHead>{t('fees.receipt.paidAt')}</TableHead>
                      <TableHead>{t('fees.collect.method')}</TableHead>
                      <TableHead className="text-right">{t('fees.collections.amount')}</TableHead>
                      <TableHead>
                        <span className="sr-only">{t('common.actions')}</span>
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {report.data.payments.map((p) => (
                      <TableRow key={p.id}>
                        <TableCell className="font-mono text-xs">
                          <span className="block">{p.receipt_no}</span>
                          <span className="text-muted-foreground">{p.invoice_no}</span>
                        </TableCell>
                        <TableCell>
                          <StudentLine student={p.student} />
                        </TableCell>
                        <TableCell>
                          <DateText value={p.paid_at} variant="datetime" />
                        </TableCell>
                        <TableCell>
                          {t(`fees.method.${p.method}`)}
                          {p.reference && <span className="block text-xs text-muted-foreground">{p.reference}</span>}
                        </TableCell>
                        <TableCell className="text-right">
                          <MoneyText poisha={p.amount_poisha} />
                        </TableCell>
                        <TableCell className="text-right">
                          <ReceiptButton
                            compact
                            paymentId={p.id}
                            label={t('fees.receipt.pdfOf', { receipt: p.receipt_no })}
                          />
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                  <TableFooter>
                    <TableRow>
                      <TableCell colSpan={4}>{t('fees.collections.total')}</TableCell>
                      <TableCell className="text-right font-semibold">
                        <MoneyText poisha={report.data.amount_poisha} />
                      </TableCell>
                      <TableCell />
                    </TableRow>
                  </TableFooter>
                </Table>
              </div>
            </>
          )}
        </>
      )}
    </>
  )
}

function DateInput({
  label,
  value,
  max,
  onChange,
}: {
  label: string
  value: string
  max: string
  onChange: (v: string) => void
}) {
  const id = useId()
  return (
    <Field className="w-44">
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Input
        id={id}
        type="date"
        value={value}
        max={max}
        required
        // An emptied date is ignored; the URL keeps a valid day.
        onChange={(e) => e.target.value && onChange(e.target.value)}
      />
    </Field>
  )
}
