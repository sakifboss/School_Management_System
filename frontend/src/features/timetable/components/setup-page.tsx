import { zodResolver } from '@hookform/resolvers/zod'
import { useQuery } from '@tanstack/react-query'
import { Coffee, Pencil, Plus, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { EmptyState } from '@/components/common/empty-state'
import { ErrorState } from '@/components/common/error-state'
import { FormDialog } from '@/components/common/form-dialog'
import { TextField } from '@/components/common/text-field'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { nullableIntInput } from '@/features/academics/schemas'
import { applyApiErrors } from '@/lib/api/form-errors'
import { localizeDigits } from '@/lib/format/numerals'

import {
  periodsQuery,
  roomsQuery,
  useDeletePeriod,
  useDeleteRoom,
  useSavePeriod,
  useSaveRoom,
  type Period,
  type Room,
} from '../api'
import { useTimetableError } from '../errors'
import { periodTime } from '../grid'
import { periodSchema, roomSchema, type PeriodValues, type RoomValues } from '../schemas'

/** /timetable/setup: the bell schedule and the rooms (timetable:write). */
export function SetupPage() {
  return (
    <div className="space-y-8">
      <Periods />
      <Rooms />
    </div>
  )
}

function Periods() {
  const { t } = useTranslation()
  const periods = useQuery(periodsQuery)
  const remove = useDeletePeriod()
  const errs = useTimetableError()
  const [editing, setEditing] = useState<Period | 'new' | null>(null)
  const [deleting, setDeleting] = useState<Period | null>(null)
  return (
    <section className="space-y-3" aria-labelledby="tt-periods">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 id="tt-periods" className="font-medium">
            {t('timetable.periods.title')}
          </h2>
          <p className="text-sm text-muted-foreground">{t('timetable.periods.hint')}</p>
        </div>
        <Button variant="outline" onClick={() => setEditing('new')}>
          <Plus className="size-4" aria-hidden />
          {t('timetable.periods.add')}
        </Button>
      </div>
      {periods.error ? (
        <ErrorState onRetry={() => void periods.refetch()} />
      ) : periods.isPending ? (
        <Skeleton className="h-40 w-full rounded-lg" aria-busy="true" />
      ) : periods.data.length === 0 ? (
        <EmptyState title={t('timetable.noPeriodsTitle')} description={t('timetable.periods.empty')} />
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <Table aria-label={t('timetable.periods.title')}>
            <TableHeader>
              <TableRow className="bg-muted/50">
                <TableHead>{t('timetable.periods.name')}</TableHead>
                <TableHead>{t('timetable.periods.time')}</TableHead>
                <TableHead>
                  <span className="sr-only">{t('common.actions')}</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {periods.data.map((p) => (
                <TableRow key={p.id}>
                  <TableCell className="font-medium">
                    {p.name}{' '}
                    {p.is_break && (
                      <Badge variant="secondary">
                        <Coffee className="size-3" aria-hidden />
                        {t('timetable.break')}
                      </Badge>
                    )}
                  </TableCell>
                  <TableCell className="tabular-nums">{periodTime(p)}</TableCell>
                  <TableCell className="text-right">
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={t('timetable.periods.editOf', { name: p.name })}
                      onClick={() => setEditing(p)}
                    >
                      <Pencil className="size-4" aria-hidden />
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-destructive"
                      aria-label={t('timetable.periods.deleteOf', { name: p.name })}
                      onClick={() => setDeleting(p)}
                    >
                      <Trash2 className="size-4" aria-hidden />
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      <PeriodDialog
        open={editing !== null}
        onOpenChange={(o) => !o && setEditing(null)}
        period={editing === 'new' || editing === null ? undefined : editing}
      />
      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(o) => !o && setDeleting(null)}
        title={t('timetable.periods.deleteTitle', { name: deleting?.name ?? '' })}
        description={t('timetable.periods.deleteHint')}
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

function PeriodDialog({
  open,
  onOpenChange,
  period,
}: {
  open: boolean
  onOpenChange: (o: boolean) => void
  period?: Period
}) {
  const { t } = useTranslation()
  const save = useSavePeriod()
  const errs = useTimetableError()
  const form = useForm<PeriodValues>({ resolver: zodResolver(periodSchema) })
  const { errors } = form.formState
  useEffect(() => {
    if (open)
      form.reset(
        period
          ? { name: period.name, start_time: period.start_time, end_time: period.end_time, is_break: period.is_break }
          : { name: '', start_time: '', end_time: '', is_break: false },
      )
  }, [open, period, form])
  const onSubmit = form.handleSubmit(async (body) => {
    try {
      await save.mutateAsync({ id: period?.id, body })
      toast.success(t('common.saved'))
      onOpenChange(false)
    } catch (err) {
      applyApiErrors(err, form.setError, ['name', 'start_time', 'end_time', 'is_break'], {
        fieldCodes: { duplicate: t('timetable.periods.duplicate') },
        fallback: errs.message(err),
      })
    }
  })
  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={period ? t('timetable.periods.edit') : t('timetable.periods.add')}
      onSubmit={onSubmit}
      pending={save.isPending}
      error={errors.root?.server?.message}
    >
      <TextField
        label={t('timetable.periods.name')}
        placeholder={t('timetable.periods.namePlaceholder')}
        autoFocus
        registration={form.register('name')}
        error={errors.name}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          label={t('timetable.periods.start')}
          type="time"
          registration={form.register('start_time')}
          error={errors.start_time}
        />
        <TextField
          label={t('timetable.periods.end')}
          type="time"
          registration={form.register('end_time')}
          error={errors.end_time}
        />
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" className="size-4 accent-primary" {...form.register('is_break')} />
        {t('timetable.periods.isBreak')}
      </label>
    </FormDialog>
  )
}

function Rooms() {
  const { t, i18n } = useTranslation()
  const rooms = useQuery(roomsQuery)
  const remove = useDeleteRoom()
  const errs = useTimetableError()
  const [editing, setEditing] = useState<Room | 'new' | null>(null)
  const [deleting, setDeleting] = useState<Room | null>(null)
  return (
    <section className="space-y-3" aria-labelledby="tt-rooms">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 id="tt-rooms" className="font-medium">
            {t('timetable.rooms.title')}
          </h2>
          <p className="text-sm text-muted-foreground">{t('timetable.rooms.hint')}</p>
        </div>
        <Button variant="outline" onClick={() => setEditing('new')}>
          <Plus className="size-4" aria-hidden />
          {t('timetable.rooms.add')}
        </Button>
      </div>
      {rooms.error ? (
        <ErrorState onRetry={() => void rooms.refetch()} />
      ) : rooms.isPending ? (
        <Skeleton className="h-32 w-full rounded-lg" aria-busy="true" />
      ) : rooms.data.length === 0 ? (
        <EmptyState title={t('timetable.rooms.emptyTitle')} description={t('timetable.rooms.empty')} />
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <Table aria-label={t('timetable.rooms.title')}>
            <TableHeader>
              <TableRow className="bg-muted/50">
                <TableHead>{t('timetable.rooms.name')}</TableHead>
                <TableHead>{t('timetable.rooms.capacity')}</TableHead>
                <TableHead>
                  <span className="sr-only">{t('common.actions')}</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rooms.data.map((r) => (
                <TableRow key={r.id}>
                  <TableCell className="font-medium">{r.name}</TableCell>
                  <TableCell className="tabular-nums">
                    {r.capacity === null ? t('common.none') : localizeDigits(r.capacity, i18n.language)}
                  </TableCell>
                  <TableCell className="text-right">
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={t('timetable.rooms.editOf', { name: r.name })}
                      onClick={() => setEditing(r)}
                    >
                      <Pencil className="size-4" aria-hidden />
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-destructive"
                      aria-label={t('timetable.rooms.deleteOf', { name: r.name })}
                      onClick={() => setDeleting(r)}
                    >
                      <Trash2 className="size-4" aria-hidden />
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      <RoomDialog
        open={editing !== null}
        onOpenChange={(o) => !o && setEditing(null)}
        room={editing === 'new' || editing === null ? undefined : editing}
      />
      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(o) => !o && setDeleting(null)}
        title={t('timetable.rooms.deleteTitle', { name: deleting?.name ?? '' })}
        description={t('timetable.rooms.deleteHint')}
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

function RoomDialog({ open, onOpenChange, room }: { open: boolean; onOpenChange: (o: boolean) => void; room?: Room }) {
  const { t } = useTranslation()
  const save = useSaveRoom()
  const errs = useTimetableError()
  const form = useForm<RoomValues>({ resolver: zodResolver(roomSchema) })
  const { errors } = form.formState
  useEffect(() => {
    if (open) form.reset(room ? { name: room.name, capacity: room.capacity } : { name: '', capacity: null })
  }, [open, room, form])
  const onSubmit = form.handleSubmit(async (body) => {
    try {
      await save.mutateAsync({ id: room?.id, body })
      toast.success(t('common.saved'))
      onOpenChange(false)
    } catch (err) {
      applyApiErrors(err, form.setError, ['name', 'capacity'], {
        fieldCodes: { duplicate: t('timetable.rooms.duplicate') },
        fallback: errs.message(err),
      })
    }
  })
  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={room ? t('timetable.rooms.edit') : t('timetable.rooms.add')}
      onSubmit={onSubmit}
      pending={save.isPending}
      error={errors.root?.server?.message}
    >
      <TextField
        label={t('timetable.rooms.name')}
        placeholder={t('timetable.rooms.namePlaceholder')}
        autoFocus
        registration={form.register('name')}
        error={errors.name}
      />
      <TextField
        label={t('timetable.rooms.capacity')}
        type="number"
        inputMode="numeric"
        min={1}
        max={1000}
        hint={t('timetable.rooms.capacityHint')}
        registration={form.register('capacity', nullableIntInput)}
        error={errors.capacity}
        errorValues={{ min: 1, max: 1000 }}
      />
    </FormDialog>
  )
}
