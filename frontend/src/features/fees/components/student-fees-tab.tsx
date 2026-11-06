import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { Banknote, ChevronDown, Wallet } from 'lucide-react'
import { Fragment, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Can } from '@/components/common/can'
import { EmptyState } from '@/components/common/empty-state'
import { ErrorState } from '@/components/common/error-state'
import { MoneyText } from '@/components/common/money-text'
import { SelectField } from '@/components/common/select-field'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import type { StudentProfile } from '@/features/students/api'
import { formatMonth } from '@/lib/format/dates'
import { cn } from '@/lib/utils'

import { statementQuery } from '../api'
import { useFeesError } from '../errors'
import { InvoiceDetails, InvoiceStatusBadge, MoneyStats } from './fee-bits'

/** Student profile tab: the fee statement of one enrollment (the current one first). */
export function StudentFeesTab({ student }: { student: StudentProfile }) {
  const { t } = useTranslation()
  const enrollments = [...student.enrollments].sort(
    (a, b) => Number(b.status === 'active') - Number(a.status === 'active'),
  )
  const [picked, setPicked] = useState<string | undefined>(undefined)
  const enrollment = enrollments.find((e) => e.id === picked) ?? enrollments[0]

  if (!enrollment)
    return <EmptyState icon={Wallet} title={t('fees.profile.title')} description={t('fees.profile.noEnrollment')} />
  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        {enrollments.length > 1 ? (
          <div className="w-full max-w-xs">
            <SelectField
              label={t('exams.profile.enrollment')}
              value={enrollment.id}
              options={enrollments.map((e) => ({
                value: e.id,
                label: `${e.academic_year_name} · ${e.class_name} · ${e.section_name}`,
              }))}
              onChange={(e) => setPicked(e.target.value)}
            />
          </div>
        ) : (
          <span />
        )}
        <Can permission="payments:write">
          <Button asChild>
            <Link to="/fees" search={{ enrollment_id: enrollment.id }}>
              <Banknote className="size-4" aria-hidden />
              {t('fees.profile.collect')}
            </Link>
          </Button>
        </Can>
      </div>
      <StatementView enrollmentId={enrollment.id} />
    </section>
  )
}

function StatementView({ enrollmentId }: { enrollmentId: string }) {
  const { t, i18n } = useTranslation()
  const statement = useQuery(statementQuery(enrollmentId))
  const errs = useFeesError()
  const [open, setOpen] = useState<string | null>(null)

  if (statement.error)
    return <ErrorState description={errs.message(statement.error)} onRetry={() => void statement.refetch()} />
  if (statement.isPending) return <Skeleton className="h-40 w-full rounded-lg" aria-busy="true" />
  const st = statement.data
  return (
    <>
      <MoneyStats
        items={[
          [t('fees.totals.billed'), st.billed_poisha],
          [t('fees.totals.discount'), st.discount_poisha],
          [t('fees.totals.paid'), st.paid_poisha],
          [t('fees.totals.due'), st.due_poisha, 'due'],
        ]}
      />
      {st.invoices.length === 0 ? (
        <EmptyState icon={Wallet} title={t('fees.profile.title')} description={t('fees.profile.empty')} />
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <Table aria-label={t('fees.profile.invoices')}>
            <TableHeader>
              <TableRow className="bg-muted/50">
                <TableHead>{t('fees.invoice.invoice')}</TableHead>
                <TableHead className="text-right">{t('fees.totals.total')}</TableHead>
                <TableHead className="text-right">{t('fees.totals.discount')}</TableHead>
                <TableHead className="text-right">{t('fees.totals.paid')}</TableHead>
                <TableHead className="text-right">{t('fees.totals.due')}</TableHead>
                <TableHead>{t('fees.invoice.status')}</TableHead>
                <TableHead>
                  <span className="sr-only">{t('common.actions')}</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {[...st.invoices]
                .sort((a, b) => b.month.localeCompare(a.month))
                .map((inv) => (
                  <Fragment key={inv.id}>
                    <TableRow className={cn(inv.status === 'cancelled' && 'text-muted-foreground line-through')}>
                      <TableCell>
                        <span className="block">{formatMonth(inv.month, i18n.language)}</span>
                        <span className="font-mono text-xs text-muted-foreground">{inv.invoice_no}</span>
                      </TableCell>
                      <TableCell className="text-right">
                        <MoneyText poisha={inv.total_poisha} />
                      </TableCell>
                      <TableCell className="text-right">
                        <MoneyText poisha={inv.discount_poisha} />
                      </TableCell>
                      <TableCell className="text-right">
                        <MoneyText poisha={inv.paid_poisha} />
                      </TableCell>
                      <TableCell className="text-right font-medium">
                        <MoneyText poisha={inv.due_poisha} />
                      </TableCell>
                      <TableCell>
                        <InvoiceStatusBadge status={inv.status} />
                      </TableCell>
                      <TableCell className="text-right">
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-expanded={open === inv.id}
                          aria-label={t('fees.invoice.detailsOf', { invoice: inv.invoice_no })}
                          onClick={() => setOpen(open === inv.id ? null : inv.id)}
                        >
                          <ChevronDown
                            className={cn('size-4 transition-transform', open === inv.id && 'rotate-180')}
                            aria-hidden
                          />
                          {t('fees.invoice.details')}
                        </Button>
                      </TableCell>
                    </TableRow>
                    {open === inv.id && (
                      <TableRow>
                        <TableCell colSpan={7} className="bg-muted/20">
                          <InvoiceDetails invoiceId={inv.id} />
                        </TableCell>
                      </TableRow>
                    )}
                  </Fragment>
                ))}
            </TableBody>
          </Table>
        </div>
      )}
    </>
  )
}
