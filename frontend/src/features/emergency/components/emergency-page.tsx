import { useQuery } from '@tanstack/react-query'
import { createColumnHelper } from '@tanstack/react-table'
import { ArrowDown, ArrowUp, Pencil, Plus, Trash2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { DataTable } from '@/components/common/data-table'
import { PageHeader } from '@/components/common/page-header'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { RowActions } from '@/features/academics/components/row-actions'
import { localizeDigits } from '@/lib/format/numerals'

import {
  contactName,
  emergencyQuery,
  moved,
  telHref,
  useDeleteContact,
  useReorderContacts,
  type EmergencyContact,
} from '../api'
import { useEmergencyError } from '../errors'
import { ContactDialog } from './contact-dialog'
import { ContactRow } from './emergency-bits'

const col = createColumnHelper<EmergencyContact>()

/**
 * /emergency-contacts (emergency:write): the school's own numbers, in the
 * order every panel shows them. Up / down buttons reorder (keyboard
 * friendly, no dragging needed); the national numbers are built in.
 */
export function EmergencyPage() {
  const { t, i18n } = useTranslation()
  const q = useQuery(emergencyQuery)
  const reorder = useReorderContacts()
  const remove = useDeleteContact()
  const errs = useEmergencyError()
  const [editing, setEditing] = useState<{ contact?: EmergencyContact } | null>(null)
  const [deleting, setDeleting] = useState<EmergencyContact | null>(null)

  const school = q.data?.school
  const columns = useMemo(() => {
    const ids = (school ?? []).map((c) => c.id)
    const move = async (index: number, by: -1 | 1) => {
      try {
        await reorder.mutateAsync(moved(ids, index, by))
      } catch (err) {
        toast.error(errs.message(err))
      }
    }
    return [
      col.display({
        id: 'order',
        header: () => <span className="sr-only">{t('emergency.order')}</span>,
        cell: ({ row }) => {
          const name = contactName(row.original, i18n.language)
          return (
            <div className="flex gap-1">
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={t('emergency.moveUp', { name })}
                disabled={row.index === 0 || reorder.isPending}
                onClick={() => void move(row.index, -1)}
              >
                <ArrowUp className="size-4" aria-hidden />
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={t('emergency.moveDown', { name })}
                disabled={row.index === ids.length - 1 || reorder.isPending}
                onClick={() => void move(row.index, 1)}
              >
                <ArrowDown className="size-4" aria-hidden />
              </Button>
            </div>
          )
        },
      }),
      col.accessor('name', {
        header: t('emergency.name'),
        cell: ({ row }) => (
          <div>
            <p className="font-medium">{row.original.name}</p>
            {row.original.name_bn && (
              <p lang="bn" className="text-xs text-muted-foreground">
                {row.original.name_bn}
              </p>
            )}
          </div>
        ),
      }),
      col.accessor('phone', {
        header: t('emergency.phone'),
        cell: (c) => (
          <a href={telHref(c.getValue())} className="tabular-nums hover:underline">
            {localizeDigits(c.getValue(), i18n.language)}
          </a>
        ),
      }),
      col.accessor('category', {
        header: t('emergency.category'),
        cell: (c) => <Badge variant="outline">{t(`emergency.categories.${c.getValue()}`)}</Badge>,
      }),
      col.accessor('notes', {
        header: t('emergency.notes'),
        cell: (c) => <span className="text-sm text-muted-foreground">{c.getValue() || t('common.none')}</span>,
      }),
      col.display({
        id: 'actions',
        header: () => <span className="sr-only">{t('common.actions')}</span>,
        cell: ({ row }) => (
          <RowActions
            label={row.original.name}
            actions={[
              { label: t('common.edit'), icon: Pencil, onSelect: () => setEditing({ contact: row.original }) },
              { label: t('common.delete'), icon: Trash2, destructive: true, onSelect: () => setDeleting(row.original) },
            ]}
          />
        ),
      }),
    ]
  }, [t, i18n.language, school, reorder, errs])

  return (
    <>
      <PageHeader
        title={t('emergency.pageTitle')}
        description={t('emergency.pageHint')}
        actions={
          <Button onClick={() => setEditing({})}>
            <Plus className="size-4" aria-hidden />
            {t('emergency.add')}
          </Button>
        }
      />
      <div className="space-y-6">
        <DataTable
          label={t('emergency.school')}
          columns={columns}
          data={school}
          isLoading={q.isPending}
          isRefreshing={reorder.isPending}
          error={q.error}
          onRetry={() => void q.refetch()}
          page={1}
          pageSize={100}
          total={school?.length ?? 0}
          onPageChange={() => {}}
          hidePagination
          getRowId={(c) => c.id}
          emptyTitle={t('emergency.emptyTitle')}
          emptyDescription={t('emergency.emptyHint')}
        />

        {q.data && (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t('emergency.national')}</CardTitle>
              <CardDescription>{t('emergency.nationalHint')}</CardDescription>
            </CardHeader>
            <CardContent>
              <ul className="divide-y">
                {q.data.national.map((c, i) => (
                  <ContactRow key={c.phone} c={c} prominent={i === 0} />
                ))}
              </ul>
            </CardContent>
          </Card>
        )}
      </div>

      <ContactDialog open={editing !== null} onOpenChange={(o) => !o && setEditing(null)} contact={editing?.contact} />
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(o) => !o && setDeleting(null)}
        title={t('emergency.deleteTitle', { name: deleting?.name ?? '' })}
        description={t('emergency.deleteHint')}
        confirmLabel={t('common.delete')}
        destructive
        onConfirm={async () => {
          if (!deleting) return
          try {
            await remove.mutateAsync(deleting.id)
            toast.success(t('common.deleted'))
          } catch (err) {
            toast.error(errs.message(err))
            throw err // keep the dialog open
          }
        }}
      />
    </>
  )
}
