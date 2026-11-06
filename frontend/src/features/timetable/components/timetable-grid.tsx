import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core'
import { AlertTriangle, GripVertical, Pencil, Plus, Trash2, X } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

import {
  conflictsOf,
  useDeleteEntry,
  useSaveEntry,
  type Conflict,
  type Day,
  type Entry,
  type TimetableView,
} from '../api'
import { useTimetableError } from '../errors'
import { bySlot, cellError, dropId, moveBody, parseDropId, periodTime, slotKey, type CellError } from '../grid'
import { useConflictText } from '../use-conflict-text'
import { EntryDialog, type EntryTarget } from './entry-dialog'

type Props = {
  view: TimetableView
  /** Edit (add, drag to move, change, remove): section routines with timetable:write. */
  editable: boolean
  section?: { id: string; classId: string; name: string }
}

/**
 * The routine as a grid: a row per day, a column per period (breaks shaded).
 * When editable, a class can be dragged to another slot (pointer or keyboard:
 * space to pick up, arrows, space to drop) or moved in its dialog. The API
 * decides clashes; a refused move stays put and the slot shows why.
 */
export function TimetableGrid({ view, editable, section }: Props) {
  const { t } = useTranslation()
  const save = useSaveEntry()
  const remove = useDeleteEntry()
  const errs = useTimetableError()
  const text = useConflictText()
  const [error, setError] = useState<CellError | null>(null)
  const [dialog, setDialogState] = useState<EntryTarget | null>(null)
  // A fresh dialog (no old clash list) each time it opens.
  const [dialogSeq, setDialogSeq] = useState(0)
  const setDialog = (next: EntryTarget | null) => {
    if (next) setDialogSeq((n) => n + 1)
    setDialogState(next)
  }
  const [deleting, setDeleting] = useState<Entry | null>(null)
  const [announce, setAnnounce] = useState('')
  // A small move before a drag starts, so clicks on the card's buttons still work.
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor),
  )
  const slots = bySlot(view.entries)
  const dayName = (d: Day) => String(t(`timetable.days.${d}`))

  const subjectOf = (entryId: string) => view.entries.find((e) => e.id === entryId)?.subject_name ?? ''
  const slotName = (drop: string) => {
    const to = parseDropId(drop)
    const p = to && view.periods.find((x) => x.id === to.periodId)
    return to && p ? `${dayName(to.day)}, ${p.name}` : ''
  }

  const clash = (day: Day, periodId: string, cs: Conflict[]) => {
    setError(cellError(day, periodId, cs))
    setAnnounce(cs.map(text).join(' '))
  }

  function onDragEnd(ev: DragEndEvent) {
    const entry = view.entries.find((e) => e.id === ev.active.id)
    const to = ev.over ? parseDropId(String(ev.over.id)) : null
    if (!entry || !to || (to.day === entry.day && to.periodId === entry.period_id)) return
    setError(null)
    save.mutate(
      { id: entry.id, body: moveBody(entry, to.day, to.periodId) },
      {
        onSuccess: (e) => {
          const msg = t('timetable.entry.moved', {
            subject: e.subject_name,
            slot: `${dayName(e.day)}, ${e.period_name}`,
          })
          toast.success(msg)
          setAnnounce(msg)
        },
        onError: (err) => {
          const cs = conflictsOf(err)
          if (cs.length > 0) {
            clash(to.day, to.periodId, cs)
            toast.error(t('timetable.clash.notMoved'))
          } else toast.error(errs.message(err))
        },
      },
    )
  }

  const grid = (
    <div className="overflow-x-auto rounded-lg border">
      <table
        className="w-full min-w-[56rem] table-fixed border-collapse text-sm"
        aria-label={t('timetable.gridOf', { name: view.name })}
      >
        <thead>
          <tr className="border-b bg-muted/50">
            <th scope="col" className="w-28 px-2 py-2 text-left font-medium">
              {t('timetable.day')}
            </th>
            {view.periods.map((p) => (
              <th key={p.id} scope="col" className="px-2 py-2 text-left font-medium">
                <span className="block">{p.name}</span>
                <span className="block text-xs font-normal text-muted-foreground tabular-nums">{periodTime(p)}</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {view.days.map((day) => (
            <tr key={day} className="border-b last:border-0">
              <th scope="row" className="bg-muted/20 px-2 py-2 text-left font-medium">
                {dayName(day)}
              </th>
              {view.periods.map((p) => {
                const key = slotKey(day, p.id)
                if (p.is_break)
                  return (
                    <td key={p.id} className="bg-muted/60 px-2 py-2 text-center text-xs text-muted-foreground">
                      {t('timetable.break')}
                    </td>
                  )
                return (
                  <Slot
                    key={p.id}
                    day={day}
                    periodId={p.id}
                    label={`${dayName(day)}, ${p.name}`}
                    editable={editable}
                    error={error?.key === key ? error : null}
                    onDismiss={() => setError(null)}
                    onAdd={() => setDialog({ mode: 'add', day, periodId: p.id })}
                    conflictText={text}
                  >
                    {(slots.get(key) ?? []).map((e) => (
                      <Card
                        key={e.id}
                        entry={e}
                        kind={view.kind}
                        editable={editable}
                        busy={save.isPending && save.variables?.id === e.id}
                        onEdit={() => setDialog({ mode: 'edit', entry: e })}
                        onDelete={() => setDeleting(e)}
                      />
                    ))}
                  </Slot>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )

  return (
    <>
      {editable ? (
        <DndContext
          sensors={sensors}
          onDragEnd={onDragEnd}
          accessibility={{
            screenReaderInstructions: { draggable: t('timetable.dnd.instructions') },
            // dnd-kit's own announcements read out ids; say the subject and the slot instead.
            announcements: {
              onDragStart: ({ active }) => t('timetable.dnd.picked', { subject: subjectOf(String(active.id)) }),
              onDragOver: ({ active, over }) =>
                over
                  ? t('timetable.dnd.over', { subject: subjectOf(String(active.id)), slot: slotName(String(over.id)) })
                  : undefined,
              onDragEnd: ({ active, over }) =>
                over
                  ? t('timetable.dnd.dropped', {
                      subject: subjectOf(String(active.id)),
                      slot: slotName(String(over.id)),
                    })
                  : t('timetable.dnd.cancelled', { subject: subjectOf(String(active.id)) }),
              onDragCancel: ({ active }) => t('timetable.dnd.cancelled', { subject: subjectOf(String(active.id)) }),
            },
          }}
        >
          {grid}
        </DndContext>
      ) : (
        grid
      )}
      <p className="sr-only" aria-live="polite">
        {announce}
      </p>
      {editable && section && (
        <EntryDialog
          key={dialogSeq}
          target={dialog}
          onOpenChange={(open) => !open && setDialog(null)}
          section={section}
          periods={view.periods}
          days={view.days as Day[]}
          onClash={clash}
        />
      )}
      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={t('timetable.entry.deleteTitle', {
          subject: deleting?.subject_name ?? '',
          slot: deleting ? `${dayName(deleting.day)}, ${deleting.period_name}` : '',
        })}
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
    </>
  )
}

function Slot({
  day,
  periodId,
  label,
  editable,
  error,
  onDismiss,
  onAdd,
  conflictText,
  children,
}: {
  day: string
  periodId: string
  label: string
  editable: boolean
  error: CellError | null
  onDismiss: () => void
  onAdd: () => void
  conflictText: (c: Conflict) => string
  children: ReactNode[]
}) {
  const { t } = useTranslation()
  const { setNodeRef, isOver } = useDroppable({ id: dropId(day, periodId), disabled: !editable })
  const empty = children.length === 0
  return (
    <td
      ref={setNodeRef}
      aria-label={label}
      data-slot-error={error ? true : undefined}
      className={cn(
        'h-20 px-1.5 py-1.5 align-top',
        isOver && 'bg-primary/10 ring-2 ring-primary/50 ring-inset',
        error && 'bg-destructive/5 ring-2 ring-destructive/60 ring-inset',
      )}
    >
      <div className="space-y-1">
        {children}
        {error && (
          <div
            role="alert"
            className="rounded-md border border-destructive/40 bg-background p-1.5 text-xs text-destructive"
          >
            <div className="flex items-start gap-1">
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
              <ul className="flex-1 space-y-0.5">
                {error.conflicts.map((c) => (
                  <li key={`${c.kind}:${c.entry.id}`}>{conflictText(c)}</li>
                ))}
              </ul>
              <button
                type="button"
                className="shrink-0 rounded p-0.5 hover:bg-destructive/10"
                aria-label={t('timetable.clash.dismiss')}
                onClick={onDismiss}
              >
                <X className="size-3.5" aria-hidden />
              </button>
            </div>
          </div>
        )}
        {editable && empty && (
          <Button
            variant="ghost"
            size="sm"
            className="h-7 w-full text-muted-foreground"
            aria-label={t('timetable.entry.addAt', { slot: label })}
            onClick={onAdd}
          >
            <Plus className="size-3.5" aria-hidden />
          </Button>
        )}
      </div>
    </td>
  )
}

function Card({
  entry: e,
  kind,
  editable,
  busy,
  onEdit,
  onDelete,
}: {
  entry: Entry
  kind: TimetableView['kind']
  editable: boolean
  busy: boolean
  onEdit: () => void
  onDelete: () => void
}) {
  const { t } = useTranslation()
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: e.id, disabled: !editable })
  const style = transform ? { transform: `translate3d(${transform.x}px, ${transform.y}px, 0)` } : undefined
  // What the card says depends on whose routine it is.
  const who = kind === 'teacher' ? `${e.class_name} · ${e.section_name}` : e.staff_name
  const where = kind === 'room' ? `${e.class_name} · ${e.section_name}` : e.room_name
  return (
    <div
      ref={setNodeRef}
      style={style}
      className={cn(
        'rounded-md border bg-background p-1.5 text-xs shadow-xs',
        isDragging && 'z-10 opacity-80 shadow-lg',
        busy && 'opacity-60',
      )}
    >
      <div className="flex items-start gap-1">
        {editable && (
          <button
            type="button"
            className="mt-0.5 shrink-0 cursor-grab touch-none rounded text-muted-foreground hover:text-foreground active:cursor-grabbing"
            aria-label={t('timetable.dnd.handle', { subject: e.subject_name })}
            {...listeners}
            {...attributes}
          >
            <GripVertical className="size-3.5" aria-hidden />
          </button>
        )}
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium" title={e.subject_name}>
            {e.subject_name}
          </p>
          <p className="truncate text-muted-foreground">{who}</p>
          {where && <p className="truncate text-muted-foreground">{where}</p>}
        </div>
      </div>
      {editable && (
        <div className="mt-1 flex justify-end gap-0.5">
          <button
            type="button"
            className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
            aria-label={t('timetable.entry.editOf', { subject: e.subject_name })}
            onClick={onEdit}
          >
            <Pencil className="size-3" aria-hidden />
          </button>
          <button
            type="button"
            className="rounded p-0.5 text-destructive hover:bg-destructive/10"
            aria-label={t('timetable.entry.deleteOf', { subject: e.subject_name })}
            onClick={onDelete}
          >
            <Trash2 className="size-3" aria-hidden />
          </button>
        </div>
      )}
    </div>
  )
}
