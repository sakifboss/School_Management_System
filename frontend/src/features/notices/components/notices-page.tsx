import { useQuery } from '@tanstack/react-query'
import { getRouteApi, Link } from '@tanstack/react-router'
import { createColumnHelper } from '@tanstack/react-table'
import { Pin, Plus } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { DataTable } from '@/components/common/data-table'
import { DateText } from '@/components/common/date-text'
import { ErrorState } from '@/components/common/error-state'
import { PageHeader } from '@/components/common/page-header'
import { SelectField } from '@/components/common/select-field'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useMe } from '@/features/auth/api'
import { hasPermission } from '@/lib/auth/permissions'

import { noticesQuery, type Notice } from '../api'
import { useAudienceText } from '../audience'
import { useNoticesError } from '../errors'
import { NoticeList, NoticeStateBadge } from './notice-bits'
import { NoticeFormDialog } from './notice-form-dialog'

const route = getRouteApi('/_app/notices/')
const col = createColumnHelper<Notice>()
const STATES = ['active', 'scheduled', 'expired'] as const

/** /notices: every notice for managers (with state filter), the notice board for everyone else. */
export function NoticesPage() {
  const { t } = useTranslation()
  const { data: me } = useMe()
  const manager = hasPermission(me, 'notices:write')
  const [adding, setAdding] = useState(false)
  return (
    <>
      <PageHeader
        title={t('notices.title')}
        description={manager ? t('notices.descriptionManager') : t('notices.description')}
        actions={
          manager && (
            <Button onClick={() => setAdding(true)}>
              <Plus className="size-4" aria-hidden />
              {t('notices.add')}
            </Button>
          )
        }
      />
      {manager ? <ManagerList /> : <Board />}
      {manager && <NoticeFormDialog open={adding} onOpenChange={setAdding} />}
    </>
  )
}

function ManagerList() {
  const { t } = useTranslation()
  const search = route.useSearch()
  const navigate = route.useNavigate()
  const notices = useQuery(noticesQuery({ page: search.page, page_size: search.page_size, state: search.state }))
  const errs = useNoticesError()
  const audience = useAudienceText()

  const columns = useMemo(
    () => [
      col.accessor('title', {
        header: t('notices.form.title'),
        cell: ({ row }) => (
          <Link
            to="/notices/$noticeId"
            params={{ noticeId: row.original.id }}
            className="font-medium underline-offset-4 hover:underline"
          >
            {row.original.is_pinned && (
              <Pin className="mr-1 inline size-3.5 text-amber-600" aria-label={t('notices.pinned')} />
            )}
            {row.original.title}
          </Link>
        ),
      }),
      col.display({
        id: 'audience',
        header: t('notices.form.audience'),
        cell: ({ row }) => <span className="text-sm">{audience(row.original)}</span>,
      }),
      col.accessor('publish_at', {
        header: t('notices.form.publishAt'),
        cell: (c) => <DateText value={c.getValue()} variant="datetime" />,
      }),
      col.accessor('expires_at', {
        header: t('notices.form.expiresAt'),
        cell: (c) => {
          const v = c.getValue()
          return v ? <DateText value={v} variant="datetime" /> : <span className="text-muted-foreground">—</span>
        },
      }),
      col.accessor('state', {
        header: t('notices.stateLabel'),
        cell: (c) => <NoticeStateBadge state={c.getValue()} />,
      }),
    ],
    [t, audience],
  )

  return (
    <>
      <div className="max-w-xs">
        <SelectField
          label={t('notices.stateLabel')}
          value={search.state ?? ''}
          placeholder={t('notices.allStates')}
          options={STATES.map((s) => ({ value: s, label: t(`notices.state.${s}`) }))}
          onChange={(e) =>
            void navigate({
              to: '.',
              search: { ...search, page: 1, state: (e.target.value || undefined) as typeof search.state },
            })
          }
        />
      </div>
      <DataTable
        label={t('notices.title')}
        columns={columns}
        data={notices.data?.data}
        isLoading={notices.isPending}
        isRefreshing={notices.isPlaceholderData}
        error={notices.error}
        errorDescription={notices.error ? errs.message(notices.error) : undefined}
        onRetry={() => void notices.refetch()}
        getRowId={(n) => n.id}
        page={search.page}
        pageSize={search.page_size}
        total={notices.data?.meta.total ?? 0}
        onPageChange={(page) => void navigate({ to: '.', search: { ...search, page } })}
        onPageSizeChange={(page_size) => void navigate({ to: '.', search: { ...search, page: 1, page_size } })}
        emptyTitle={t('notices.board.emptyTitle')}
        emptyDescription={t('notices.emptyManager')}
      />
    </>
  )
}

function Board() {
  const search = route.useSearch()
  const notices = useQuery(noticesQuery({ page: search.page, page_size: search.page_size }))
  const errs = useNoticesError()
  if (notices.error)
    return <ErrorState description={errs.message(notices.error)} onRetry={() => void notices.refetch()} />
  if (notices.isPending) return <Skeleton className="h-48 w-full rounded-lg" aria-busy="true" />
  return <NoticeList notices={notices.data.data} />
}
