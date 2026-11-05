import { useQuery } from '@tanstack/react-query'
import { getRouteApi, Link } from '@tanstack/react-router'
import { createColumnHelper } from '@tanstack/react-table'
import { KeyRound, Plus } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Can } from '@/components/common/can'
import { DataTable } from '@/components/common/data-table'
import { PageHeader } from '@/components/common/page-header'
import { SearchInput } from '@/components/common/search-input'
import { SelectField } from '@/components/common/select-field'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'

import { staffListQuery, type Staff } from '../api'
import { useStaffError } from '../errors'
import { STAFF_STATUSES, STAFF_TYPES } from '../schemas'
import { StaffFormDialog } from './staff-form-dialog'
import { StaffTabs } from './staff-tabs'

const route = getRouteApi('/_app/staff/')
const col = createColumnHelper<Staff>()

export function StaffPage() {
  const { t } = useTranslation()
  const search = route.useSearch()
  const navigate = route.useNavigate()
  const staff = useQuery(staffListQuery(search))
  const errs = useStaffError()
  const [adding, setAdding] = useState(false)

  // Filters live in the URL; changing one goes back to page 1.
  const setFilter = (patch: Partial<typeof search>) =>
    void navigate({ to: '.', search: { ...search, ...patch, page: 1 } })
  const filtered = !!(search.staff_type || search.status || search.q)

  const columns = useMemo(
    () => [
      col.accessor('employee_code', {
        header: t('staff.list.code'),
        cell: (c) => <span className="font-mono text-xs">{c.getValue()}</span>,
      }),
      col.accessor('full_name', {
        header: t('staff.list.name'),
        cell: ({ row }) => (
          <Link
            to="/staff/$staffId"
            params={{ staffId: row.original.id }}
            className="inline-flex flex-col font-medium underline-offset-4 hover:underline"
          >
            <span>{row.original.full_name}</span>
            {row.original.full_name_bn && (
              <span className="text-xs font-normal text-muted-foreground" lang="bn">
                {row.original.full_name_bn}
              </span>
            )}
          </Link>
        ),
      }),
      col.accessor('staff_type', {
        header: t('staff.list.role'),
        cell: ({ row }) => (
          <span className="flex flex-col">
            <span>{t(`staff.types.${row.original.staff_type}`)}</span>
            {row.original.designation && (
              <span className="text-xs text-muted-foreground">{row.original.designation}</span>
            )}
          </span>
        ),
      }),
      col.accessor('phone', {
        header: t('staff.fields.phone'),
        cell: (c) => <span className="tabular-nums">{c.getValue() || t('common.none')}</span>,
      }),
      col.accessor('status', {
        header: t('staff.fields.status'),
        cell: ({ row }) => (
          <span className="flex flex-wrap items-center gap-1.5">
            <Badge variant={row.original.status === 'active' ? 'secondary' : 'outline'}>
              {t(`staff.statuses.${row.original.status}`)}
            </Badge>
            {row.original.has_login && (
              <KeyRound className="size-3.5 text-muted-foreground" aria-label={t('staff.list.hasLogin')} />
            )}
          </span>
        ),
      }),
    ],
    [t],
  )

  return (
    <>
      <PageHeader
        title={t('staff.title')}
        description={t('staff.description')}
        actions={
          <Can permission="staff:write">
            <Button onClick={() => setAdding(true)}>
              <Plus className="size-4" aria-hidden />
              {t('staff.list.add')}
            </Button>
          </Can>
        }
      />
      <StaffTabs />

      <div className="grid gap-3 sm:grid-cols-3">
        <SelectField
          label={t('staff.list.type')}
          value={search.staff_type ?? ''}
          placeholder={t('staff.list.allTypes')}
          options={STAFF_TYPES.map((s) => ({ value: s, label: t(`staff.types.${s}`) }))}
          onChange={(e) => setFilter({ staff_type: (e.target.value || undefined) as typeof search.staff_type })}
        />
        <SelectField
          label={t('staff.fields.status')}
          value={search.status ?? ''}
          placeholder={t('staff.list.allStatuses')}
          options={STAFF_STATUSES.map((s) => ({ value: s, label: t(`staff.statuses.${s}`) }))}
          onChange={(e) => setFilter({ status: (e.target.value || undefined) as typeof search.status })}
        />
        <div className="flex flex-col justify-end gap-2">
          <SearchInput
            value={search.q}
            label={t('common.search')}
            placeholder={t('staff.list.searchPlaceholder')}
            onChange={(q) => setFilter({ q })}
          />
        </div>
      </div>
      {filtered && (
        <div>
          <Button
            variant="link"
            className="h-auto p-0"
            onClick={() => void navigate({ to: '.', search: { page: 1, page_size: search.page_size } })}
          >
            {t('staff.list.clearFilters')}
          </Button>
        </div>
      )}

      <DataTable
        label={t('staff.list.label')}
        columns={columns}
        data={staff.data?.data}
        isLoading={staff.isPending}
        isRefreshing={staff.isPlaceholderData}
        error={staff.error}
        errorDescription={staff.error ? errs.message(staff.error) : undefined}
        onRetry={() => void staff.refetch()}
        page={search.page}
        pageSize={search.page_size}
        total={staff.data?.meta.total ?? 0}
        onPageChange={(page) => void navigate({ to: '.', search: { ...search, page } })}
        onPageSizeChange={(page_size) => void navigate({ to: '.', search: { ...search, page_size, page: 1 } })}
        getRowId={(s) => s.id}
        emptyTitle={filtered ? undefined : t('staff.list.emptyTitle')}
        emptyDescription={filtered ? undefined : t('staff.list.emptyHint')}
      />

      <StaffFormDialog open={adding} onOpenChange={setAdding} />
    </>
  )
}
