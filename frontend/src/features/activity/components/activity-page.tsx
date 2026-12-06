import { useQuery } from '@tanstack/react-query'
import { getRouteApi } from '@tanstack/react-router'
import { createColumnHelper } from '@tanstack/react-table'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'

import { DataTable } from '@/components/common/data-table'
import { DateText } from '@/components/common/date-text'
import { PageHeader } from '@/components/common/page-header'
import { SelectField } from '@/components/common/select-field'
import { useGenericError } from '@/features/auth/components/use-generic-error'

import { activityQuery, ENTITIES, type ActivityItem } from '../api'
import { ActivitySentence } from './activity-bits'

const route = getRouteApi('/_app/activity')
const col = createColumnHelper<ActivityItem>()

/** /activity?entity=&page=&page_size=: who changed what, newest first (audit:read). */
export function ActivityPage() {
  const { t } = useTranslation()
  const search = route.useSearch()
  const navigate = route.useNavigate()
  const generic = useGenericError()
  const q = useQuery(activityQuery({ page: search.page, page_size: search.page_size, entity: search.entity }))

  const columns = useMemo(
    () => [
      col.display({
        id: 'what',
        header: t('activity.what'),
        cell: ({ row }) => <ActivitySentence item={row.original} />,
      }),
      col.accessor('entity', {
        header: t('activity.entity'),
        cell: (c) => <span className="text-sm">{t(`activity.entities.${c.getValue()}` as never)}</span>,
      }),
      col.accessor('created_at', {
        header: t('activity.when'),
        cell: (c) => <DateText value={c.getValue()} variant="datetime" className="whitespace-nowrap" />,
      }),
    ],
    [t],
  )

  return (
    <>
      <PageHeader title={t('activity.title')} description={t('activity.description')} />
      <div className="max-w-xs">
        <SelectField
          label={t('activity.entity')}
          value={search.entity ?? ''}
          placeholder={t('activity.allEntities')}
          options={ENTITIES.map((e) => ({ value: e, label: t(`activity.entities.${e}`) }))}
          onChange={(e) =>
            void navigate({
              to: '.',
              search: { ...search, page: 1, entity: (e.target.value || undefined) as typeof search.entity },
            })
          }
        />
      </div>
      <DataTable
        label={t('activity.title')}
        columns={columns}
        data={q.data?.data}
        isLoading={q.isPending}
        isRefreshing={q.isPlaceholderData}
        error={q.error}
        errorDescription={q.error ? generic(q.error) : undefined}
        onRetry={() => void q.refetch()}
        getRowId={(a) => a.id}
        page={search.page}
        pageSize={search.page_size}
        total={q.data?.meta.total ?? 0}
        onPageChange={(page) => void navigate({ to: '.', search: { ...search, page } })}
        onPageSizeChange={(page_size) => void navigate({ to: '.', search: { ...search, page: 1, page_size } })}
        emptyTitle={t('activity.emptyTitle')}
        emptyDescription={search.entity ? t('activity.emptyFiltered') : t('activity.empty')}
      />
    </>
  )
}
