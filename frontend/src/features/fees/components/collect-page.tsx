import { useQuery } from '@tanstack/react-query'
import { getRouteApi, Link } from '@tanstack/react-router'
import { ArrowLeft, ChevronDown, ChevronRight, PartyPopper, Search, UserRound } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Can } from '@/components/common/can'
import { EmptyState } from '@/components/common/empty-state'
import { ErrorState } from '@/components/common/error-state'
import { MoneyText } from '@/components/common/money-text'
import { SearchInput } from '@/components/common/search-input'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { studentsQuery } from '@/features/students/api'
import { formatMonth } from '@/lib/format/dates'
import { localizeDigits } from '@/lib/format/numerals'
import { cn } from '@/lib/utils'

import { statementQuery, type Invoice } from '../api'
import { useFeesError } from '../errors'
import { InvoiceDetails, InvoiceStatusBadge, MoneyStats, StudentLine } from './fee-bits'
import { InvoiceActions } from './invoice-actions'
import { PayForm } from './pay-form'
import { ReceiptCard } from './receipt-card'

const route = getRouteApi('/_app/fees/')

/**
 * /fees?q=&enrollment_id=&payment_id=: the counter screen.
 * 1 search a student → 2 their dues → 3 pay one invoice → 4 the receipt.
 * Each step lives in the URL, so reload / back keep the place.
 */
export function CollectPage() {
  const search = route.useSearch()
  return search.enrollment_id ? (
    <StudentFees key={search.enrollment_id} enrollmentId={search.enrollment_id} paymentId={search.payment_id} />
  ) : (
    <StudentSearch />
  )
}

function StudentSearch() {
  const { t, i18n } = useTranslation()
  const search = route.useSearch()
  const navigate = route.useNavigate()
  const q = search.q ?? ''
  const results = useQuery({
    ...studentsQuery({ q, status: 'active', page: 1, page_size: 10 }),
    enabled: q.length >= 2,
  })

  return (
    <section className="space-y-4" aria-labelledby="collect-search">
      <h2 id="collect-search" className="font-medium">
        {t('fees.collect.step1')}
      </h2>
      <div className="max-w-xl">
        <SearchInput
          value={search.q}
          label={t('fees.collect.searchLabel')}
          placeholder={t('fees.collect.searchPlaceholder')}
          onChange={(next) => void navigate({ to: '.', search: { q: next } })}
        />
      </div>
      {q.length < 2 ? (
        <EmptyState icon={Search} title={t('fees.collect.searchTitle')} description={t('fees.collect.searchHint')} />
      ) : results.error ? (
        <ErrorState onRetry={() => void results.refetch()} />
      ) : results.isPending ? (
        <Skeleton className="h-32 w-full rounded-lg" aria-busy="true" />
      ) : results.data.data.length === 0 ? (
        <EmptyState icon={UserRound} title={t('common.noResults')} description={t('fees.collect.noStudents')} />
      ) : (
        <ul className="divide-y rounded-lg border" aria-label={t('fees.collect.results')}>
          {results.data.data.map((s) => (
            <li key={s.id}>
              <Link
                to="/fees"
                search={{ enrollment_id: s.enrollment.id }}
                className="flex items-center justify-between gap-4 px-4 py-3 hover:bg-muted/50 focus-visible:bg-muted/50"
              >
                <span className="flex flex-col">
                  <span className="font-medium">{s.full_name}</span>
                  <span className="text-xs text-muted-foreground">
                    <span className="font-mono">{s.student_code}</span> · {s.enrollment.class_name} ·{' '}
                    {s.enrollment.section_name} ·{' '}
                    {t('students.list.rollShort', { roll: localizeDigits(s.enrollment.roll, i18n.language) })}
                  </span>
                </span>
                <ChevronRight className="size-4 text-muted-foreground" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

const isDue = (i: Invoice) => i.status === 'unpaid' || i.status === 'partial'

function StudentFees({ enrollmentId, paymentId }: { enrollmentId: string; paymentId?: string }) {
  const { t, i18n } = useTranslation()
  const navigate = route.useNavigate()
  const statement = useQuery(statementQuery(enrollmentId))
  const errs = useFeesError()
  const [picked, setPicked] = useState<string | null>(null)
  const [open, setOpen] = useState<string | null>(null)

  if (statement.error)
    return <ErrorState description={errs.message(statement.error)} onRetry={() => void statement.refetch()} />
  if (statement.isPending) return <Skeleton className="h-72 w-full rounded-lg" aria-busy="true" />
  const st = statement.data
  // Oldest month first: the usual order to clear dues.
  const dues = st.invoices.filter(isDue).sort((a, b) => a.month.localeCompare(b.month))
  const invoice = dues.find((i) => i.id === picked) ?? dues[0]

  return (
    <div className="space-y-6">
      <Link
        to="/fees"
        search={{}}
        className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" aria-hidden />
        {t('fees.collect.otherStudent')}
      </Link>
      <Card>
        <CardContent className="space-y-4">
          <StudentLine student={st.student} />
          <MoneyStats
            items={[
              [t('fees.totals.billed'), st.billed_poisha],
              [t('fees.totals.discount'), st.discount_poisha],
              [t('fees.totals.paid'), st.paid_poisha],
              [t('fees.totals.due'), st.due_poisha, 'due'],
            ]}
          />
        </CardContent>
      </Card>

      {paymentId ? (
        <ReceiptCard
          paymentId={paymentId}
          onDone={() => void navigate({ to: '.', search: { enrollment_id: enrollmentId } })}
        />
      ) : dues.length === 0 ? (
        <EmptyState icon={PartyPopper} title={t('fees.collect.noDuesTitle')} description={t('fees.collect.noDues')} />
      ) : (
        <>
          <section className="space-y-2" aria-labelledby="collect-dues">
            <h2 id="collect-dues" className="font-medium">
              {t('fees.collect.step2')}
            </h2>
            <fieldset className="divide-y rounded-lg border">
              <legend className="sr-only">{t('fees.collect.pickInvoice')}</legend>
              {dues.map((d) => (
                <div key={d.id} className={cn('px-4 py-3', d.id === invoice?.id && 'bg-muted/40')}>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <label className="flex cursor-pointer items-center gap-3">
                      <input
                        type="radio"
                        name="invoice"
                        className="size-4 accent-primary"
                        checked={d.id === invoice?.id}
                        onChange={() => setPicked(d.id)}
                      />
                      <span className="flex flex-col">
                        <span className="font-medium">{formatMonth(d.month, i18n.language)}</span>
                        <span className="font-mono text-xs text-muted-foreground">{d.invoice_no}</span>
                      </span>
                    </label>
                    <span className="flex flex-wrap items-center gap-3 text-sm">
                      <span className="text-muted-foreground">
                        {t('fees.totals.total')} <MoneyText poisha={d.total_poisha} />
                      </span>
                      {d.paid_poisha > 0 && (
                        <span className="text-muted-foreground">
                          {t('fees.totals.paid')} <MoneyText poisha={d.paid_poisha} />
                        </span>
                      )}
                      {d.discount_poisha > 0 && (
                        <span className="text-muted-foreground">
                          {t('fees.totals.discount')} <MoneyText poisha={d.discount_poisha} />
                        </span>
                      )}
                      <span className="font-semibold">
                        {t('fees.totals.due')} <MoneyText poisha={d.due_poisha} />
                      </span>
                      <InvoiceStatusBadge status={d.status} />
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-expanded={open === d.id}
                        onClick={() => setOpen(open === d.id ? null : d.id)}
                      >
                        <ChevronDown
                          className={cn('size-4 transition-transform', open === d.id && 'rotate-180')}
                          aria-hidden
                        />
                        {t('fees.invoice.details')}
                      </Button>
                      <InvoiceActions invoice={d} />
                    </span>
                  </div>
                  {open === d.id && (
                    <div className="mt-3 rounded-md border bg-background p-3">
                      <InvoiceDetails invoiceId={d.id} />
                    </div>
                  )}
                </div>
              ))}
            </fieldset>
          </section>

          {invoice && (
            <Can permission="payments:write">
              <section className="space-y-2" aria-labelledby="collect-pay">
                <h2 id="collect-pay" className="font-medium">
                  {t('fees.collect.step3', { month: formatMonth(invoice.month, i18n.language) })}
                </h2>
                <Card>
                  <CardContent>
                    {/* A new invoice starts with its own due as the amount. */}
                    <PayForm
                      key={`${invoice.id}:${invoice.due_poisha}`}
                      invoice={invoice}
                      onPaid={(p) =>
                        void navigate({ to: '.', search: { enrollment_id: enrollmentId, payment_id: p.id } })
                      }
                    />
                  </CardContent>
                </Card>
              </section>
            </Can>
          )}
        </>
      )}
    </div>
  )
}
