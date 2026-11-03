import { useQuery } from '@tanstack/react-query'
import { getRouteApi } from '@tanstack/react-router'
import { createColumnHelper } from '@tanstack/react-table'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { Can } from '@/components/common/can'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { DataTable } from '@/components/common/data-table'
import { SearchInput } from '@/components/common/search-input'
import { Button } from '@/components/ui/button'
import { useMe } from '@/features/auth/api'
import { hasPermission } from '@/lib/auth/permissions'
import { localizeDigits } from '@/lib/format/numerals'

import { subjectsQuery, useDeleteSubject, type Subject } from '../api'
import { useAcademicsError } from '../errors'
import { RowActions } from './row-actions'
import { SubjectDialog } from './subject-dialog'

// The route owns the URL search params (page, page_size, q).
const route = getRouteApi('/_app/academics/subjects')
const col = createColumnHelper<Subject>()

export function SubjectsPage() {
  const { t, i18n } = useTranslation()
  const n = (v: number) => localizeDigits(v, i18n.language)
  const search = route.useSearch()
  const navigate = route.useNavigate()
  const subjects = useQuery(subjectsQuery(search))
  const { data: me } = useMe()
  const canWrite = hasPermission(me, 'academics:write')
  const remove = useDeleteSubject()
  const errs = useAcademicsError()

  const [editing, setEditing] = useState<{ subject?: Subject } | null>(null)
  const [deleting, setDeleting] = useState<Subject | null>(null)

  const marks = (full: number, pass: number) =>
    full === 0 ? (
      <span className="text-muted-foreground">—</span>
    ) : (
      <span className="tabular-nums">{`${n(full)} / ${n(pass)}`}</span>
    )

  const columns = useMemo(
    () => [
      col.accessor('code', {
        header: t('academics.subjects.code'),
        cell: (c) => <span className="font-mono">{c.getValue()}</span>,
      }),
      col.accessor('name', {
        header: t('academics.subjects.name'),
        cell: ({ row }) => (
          <div>
            <p className="font-medium">{row.original.name}</p>
            {row.original.name_bn && (
              <p className="text-xs text-muted-foreground" lang="bn">
                {row.original.name_bn}
              </p>
            )}
          </div>
        ),
      }),
      col.display({
        id: 'cq',
        header: t('academics.subjects.cq'),
        cell: ({ row }) => marks(row.original.cq_full_marks, row.original.cq_pass_marks),
      }),
      col.display({
        id: 'mcq',
        header: t('academics.subjects.mcq'),
        cell: ({ row }) => marks(row.original.mcq_full_marks, row.original.mcq_pass_marks),
      }),
      col.display({
        id: 'practical',
        header: t('academics.subjects.practical'),
        cell: ({ row }) => marks(row.original.practical_full_marks, row.original.practical_pass_marks),
      }),
      col.accessor('total_full_marks', {
        header: t('academics.subjects.total'),
        cell: (c) => <span className="font-medium tabular-nums">{n(c.getValue())}</span>,
      }),
      col.display({
        id: 'actions',
        header: () => <span className="sr-only">{t('common.actions')}</span>,
        cell: ({ row }) =>
          canWrite && (
            <RowActions
              label={row.original.name}
              actions={[
                { label: t('common.edit'), icon: Pencil, onSelect: () => setEditing({ subject: row.original }) },
                {
                  label: t('common.delete'),
                  icon: Trash2,
                  destructive: true,
                  onSelect: () => setDeleting(row.original),
                },
              ]}
            />
          ),
      }),
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps -- n/marks only depend on the language
    [t, canWrite, i18n.language],
  )

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SearchInput
          value={search.q}
          placeholder={t('academics.subjects.searchPlaceholder')}
          // A new search starts again at page 1.
          onChange={(q) => void navigate({ to: '.', search: { ...search, q, page: 1 } })}
        />
        <Can permission="academics:write">
          <Button onClick={() => setEditing({})}>
            <Plus className="size-4" aria-hidden />
            {t('academics.subjects.add')}
          </Button>
        </Can>
      </div>

      <DataTable
        label={t('academics.tabs.subjects')}
        columns={columns}
        data={subjects.data?.data}
        isLoading={subjects.isPending}
        isRefreshing={subjects.isPlaceholderData}
        error={subjects.error}
        onRetry={() => void subjects.refetch()}
        page={search.page}
        pageSize={search.page_size}
        total={subjects.data?.meta.total ?? 0}
        onPageChange={(page) => void navigate({ to: '.', search: { ...search, page } })}
        onPageSizeChange={(page_size) => void navigate({ to: '.', search: { ...search, page_size, page: 1 } })}
        getRowId={(s) => s.id}
        emptyTitle={search.q ? undefined : t('academics.subjects.emptyTitle')}
        emptyDescription={search.q ? undefined : t('academics.subjects.emptyHint')}
      />

      <SubjectDialog open={editing !== null} onOpenChange={(o) => !o && setEditing(null)} subject={editing?.subject} />
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(o) => !o && setDeleting(null)}
        title={t('academics.subjects.deleteTitle', { name: deleting?.name ?? '' })}
        description={t('academics.years.deleteHint')}
        confirmLabel={t('common.delete')}
        destructive
        onConfirm={async () => {
          try {
            await remove.mutateAsync(deleting!.id)
            toast.success(t('common.deleted'))
          } catch (err) {
            toast.error(errs.message(err))
            throw err
          }
        }}
      />
    </section>
  )
}
