import { useQuery } from '@tanstack/react-query'
import { createColumnHelper } from '@tanstack/react-table'
import { CalendarCheck, Pencil, Plus, Trash2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { Can } from '@/components/common/can'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { DataTable } from '@/components/common/data-table'
import { DateText } from '@/components/common/date-text'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useMe } from '@/features/auth/api'
import { hasPermission } from '@/lib/auth/permissions'

import { useActivateYear, useDeleteYear, yearsQuery, type AcademicYear } from '../api'
import { useAcademicsError } from '../errors'
import { RowActions } from './row-actions'
import { YearDialog } from './year-dialog'

const col = createColumnHelper<AcademicYear>()

export function YearsPage() {
  const { t } = useTranslation()
  const years = useQuery(yearsQuery)
  const { data: me } = useMe()
  const canWrite = hasPermission(me, 'academics:write')
  const activate = useActivateYear()
  const remove = useDeleteYear()
  const errs = useAcademicsError()

  // Which dialog is open, and for which year.
  const [editing, setEditing] = useState<{ year?: AcademicYear } | null>(null)
  const [activating, setActivating] = useState<AcademicYear | null>(null)
  const [deleting, setDeleting] = useState<AcademicYear | null>(null)

  const columns = useMemo(
    () => [
      col.accessor('name', {
        header: t('academics.years.name'),
        cell: (c) => <span className="font-medium">{c.getValue()}</span>,
      }),
      col.accessor('start_date', {
        header: t('academics.years.start'),
        cell: (c) => <DateText value={c.getValue()} />,
      }),
      col.accessor('end_date', { header: t('academics.years.end'), cell: (c) => <DateText value={c.getValue()} /> }),
      col.accessor('is_active', {
        header: t('academics.years.status'),
        cell: (c) =>
          c.getValue() ? (
            <Badge>{t('academics.years.active')}</Badge>
          ) : (
            <Badge variant="outline">{t('academics.years.inactive')}</Badge>
          ),
      }),
      col.display({
        id: 'actions',
        header: () => <span className="sr-only">{t('common.actions')}</span>,
        cell: ({ row }) =>
          canWrite && (
            <RowActions
              label={row.original.name}
              actions={[
                {
                  label: t('academics.years.setActive'),
                  icon: CalendarCheck,
                  onSelect: () => setActivating(row.original),
                  hidden: row.original.is_active,
                },
                { label: t('common.edit'), icon: Pencil, onSelect: () => setEditing({ year: row.original }) },
                {
                  label: t('common.delete'),
                  icon: Trash2,
                  destructive: true,
                  onSelect: () => setDeleting(row.original),
                  hidden: row.original.is_active, // the API refuses it anyway (409)
                },
              ]}
            />
          ),
      }),
    ],
    [t, canWrite],
  )

  const rows = years.data ?? undefined
  return (
    <section className="space-y-4">
      <div className="flex justify-end">
        <Can permission="academics:write">
          <Button onClick={() => setEditing({})}>
            <Plus className="size-4" aria-hidden />
            {t('academics.years.add')}
          </Button>
        </Can>
      </div>

      <DataTable
        label={t('academics.tabs.years')}
        columns={columns}
        data={rows}
        isLoading={years.isPending}
        error={years.error}
        onRetry={() => void years.refetch()}
        page={1}
        pageSize={100}
        total={rows?.length ?? 0}
        onPageChange={() => {}}
        hidePagination
        getRowId={(y) => y.id}
        emptyTitle={t('academics.years.emptyTitle')}
        emptyDescription={t('academics.years.emptyHint')}
      />

      <YearDialog open={editing !== null} onOpenChange={(o) => !o && setEditing(null)} year={editing?.year} />

      <ConfirmDialog
        open={activating !== null}
        onOpenChange={(o) => !o && setActivating(null)}
        title={t('academics.years.activateTitle', { name: activating?.name ?? '' })}
        description={t('academics.years.activateHint')}
        confirmLabel={t('academics.years.setActive')}
        onConfirm={async () => {
          if (!activating) return
          try {
            await activate.mutateAsync(activating.id)
            toast.success(t('academics.years.activated', { name: activating.name }))
          } catch (err) {
            toast.error(errs.message(err))
            throw err // keep the dialog open
          }
        }}
      />

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(o) => !o && setDeleting(null)}
        title={t('academics.years.deleteTitle', { name: deleting?.name ?? '' })}
        description={t('academics.years.deleteHint')}
        confirmLabel={t('common.delete')}
        destructive
        onConfirm={async () => {
          if (!deleting) return
          try {
            await remove.mutateAsync(deleting.id)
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
