import { useQuery } from '@tanstack/react-query'
import { getRouteApi, Link } from '@tanstack/react-router'
import { createColumnHelper } from '@tanstack/react-table'
import { Banknote } from 'lucide-react'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'

import { Can } from '@/components/common/can'
import { DataTable } from '@/components/common/data-table'
import { MoneyText } from '@/components/common/money-text'
import { SelectField } from '@/components/common/select-field'
import { Button } from '@/components/ui/button'
import { classesQuery } from '@/features/academics/api'
import { useActiveYearMonths } from '@/features/attendance/use-active-year-months'
import { formatMonth } from '@/lib/format/dates'
import { localizeDigits } from '@/lib/format/numerals'

import { duesQuery, type Invoice } from '../api'
import { useFeesError } from '../errors'
import { InvoiceStatusBadge, MoneyStats, StudentLine } from './fee-bits'

const route = getRouteApi('/_app/fees/dues')
const col = createColumnHelper<Invoice>()

/** /fees/dues?month=&class_id=&section_id=&page=: who still owes, with the API's totals. */
export function DuesPage() {
  const { t, i18n } = useTranslation()
  const search = route.useSearch()
  const navigate = route.useNavigate()
  const dues = useQuery(duesQuery(search))
  const classes = useQuery(classesQuery)
  const months = useActiveYearMonths()
  const errs = useFeesError()
  const klass = classes.data?.find((c) => c.id === search.class_id)
  const setFilter = (patch: Partial<typeof search>) =>
    void navigate({ to: '.', search: { ...search, ...patch, page: 1 } })

  const columns = useMemo(
    () => [
      col.accessor('invoice_no', {
        header: t('fees.invoice.invoice'),
        cell: ({ row }) => (
          <span className="flex flex-col">
            <span>{formatMonth(row.original.month, i18n.language)}</span>
            <span className="font-mono text-xs text-muted-foreground">{row.original.invoice_no}</span>
          </span>
        ),
      }),
      col.accessor('student', {
        header: t('fees.invoice.student'),
        cell: ({ row }) => <StudentLine student={row.original.student} />,
      }),
      col.accessor('total_poisha', {
        header: () => <span className="block text-right">{t('fees.totals.total')}</span>,
        cell: (c) => <MoneyText poisha={c.getValue()} className="block text-right" />,
      }),
      col.accessor('paid_poisha', {
        header: () => <span className="block text-right">{t('fees.totals.paid')}</span>,
        cell: (c) => <MoneyText poisha={c.getValue()} className="block text-right" />,
      }),
      col.accessor('due_poisha', {
        header: () => <span className="block text-right">{t('fees.totals.due')}</span>,
        cell: (c) => <MoneyText poisha={c.getValue()} className="block text-right font-semibold" />,
      }),
      col.accessor('status', {
        header: t('fees.invoice.status'),
        cell: (c) => <InvoiceStatusBadge status={c.getValue()} />,
      }),
      col.display({
        id: 'collect',
        header: () => <span className="sr-only">{t('common.actions')}</span>,
        cell: ({ row }) => (
          <Can permission="payments:write">
            <Button asChild variant="outline" size="sm">
              <Link
                to="/fees"
                search={{ enrollment_id: row.original.student.enrollment_id }}
                aria-label={t('fees.dues.collectFrom', { name: row.original.student.full_name })}
              >
                <Banknote className="size-4" aria-hidden />
                {t('fees.collect.collect')}
              </Link>
            </Button>
          </Can>
        ),
      }),
    ],
    [t, i18n.language],
  )

  const totals = dues.data?.totals
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-3">
        <SelectField
          label={t('fees.filters.month')}
          value={search.month ?? ''}
          placeholder={t('fees.filters.allMonths')}
          options={months.map((m) => ({ value: m, label: formatMonth(m, i18n.language) }))}
          onChange={(e) => setFilter({ month: e.target.value || undefined })}
        />
        <SelectField
          label={t('fees.filters.class')}
          value={search.class_id ?? ''}
          placeholder={t('fees.filters.allClasses')}
          options={(classes.data ?? []).map((c) => ({ value: c.id, label: c.name }))}
          onChange={(e) => setFilter({ class_id: e.target.value || undefined, section_id: undefined })}
        />
        <SelectField
          label={t('fees.filters.section')}
          value={search.section_id ?? ''}
          placeholder={t('fees.filters.allSections')}
          disabled={!klass}
          options={(klass?.sections ?? []).map((s) => ({ value: s.id, label: s.name }))}
          onChange={(e) => setFilter({ section_id: e.target.value || undefined })}
        />
      </div>
      {totals && (
        <section aria-label={t('fees.dues.totals')} className="space-y-2">
          <p className="text-sm text-muted-foreground">
            {t('fees.dues.count', { invoices: localizeDigits(totals.invoices, i18n.language) })}
          </p>
          <MoneyStats
            items={[
              [t('fees.totals.billed'), totals.total_poisha],
              [t('fees.totals.discount'), totals.discount_poisha],
              [t('fees.totals.paid'), totals.paid_poisha],
              [t('fees.totals.due'), totals.due_poisha, 'due'],
            ]}
          />
        </section>
      )}
      <DataTable
        label={t('fees.dues.table')}
        columns={columns}
        data={dues.data?.data}
        isLoading={dues.isPending}
        isRefreshing={dues.isPlaceholderData}
        error={dues.error}
        errorDescription={dues.error ? errs.message(dues.error) : undefined}
        onRetry={() => void dues.refetch()}
        getRowId={(i) => i.id}
        page={search.page}
        pageSize={search.page_size}
        total={dues.data?.meta.total ?? 0}
        onPageChange={(page) => void navigate({ to: '.', search: { ...search, page } })}
        onPageSizeChange={(page_size) => void navigate({ to: '.', search: { ...search, page: 1, page_size } })}
        emptyTitle={t('fees.dues.emptyTitle')}
        emptyDescription={t('fees.dues.empty')}
      />
    </>
  )
}
