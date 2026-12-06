import { useQuery } from '@tanstack/react-query'
import { getRouteApi } from '@tanstack/react-router'
import { CalendarDays, ChevronLeft, ChevronRight, MapPin, Pencil, Plus, Trash2, Users } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { EmptyState } from '@/components/common/empty-state'
import { ErrorState } from '@/components/common/error-state'
import { PageHeader } from '@/components/common/page-header'
import { NativeSelect } from '@/components/common/select-field'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { useMe } from '@/features/auth/api'
import { hasPermission } from '@/lib/auth/permissions'
import { formatDate, formatMonth, todayInDhaka } from '@/lib/format/dates'
import { localizeDigits } from '@/lib/format/numerals'
import { cn } from '@/lib/utils'

import { eventsQuery, useDeleteEvent, type SchoolEvent } from '../api'
import {
  CATEGORIES,
  CATEGORY_STYLE,
  eventsInMonth,
  eventsOn,
  gridRange,
  monthGrid,
  monthOf,
  shiftMonth,
  WEEKDAYS,
} from '../calendar'
import { useEventsError } from '../errors'
import { useEventAudience, useEventWhen } from '../use-event-text'
import { CategoryBadge } from './event-bits'
import { EventFormDialog } from './event-form-dialog'

const route = getRouteApi('/_app/calendar')

// Weekday names from a known week: 2026-03-07 is a Saturday.
const weekdayDate = (wd: number) => `2026-03-${String(7 + ((wd - 6 + 7) % 7)).padStart(2, '0')}`

type Editing = { event?: SchoolEvent; day: string } | null

/** /calendar?month=YYYY-MM&category=: the school calendar, a month at a time. */
export function CalendarPage() {
  const { t, i18n } = useTranslation()
  const lang = i18n.language
  const { data: me } = useMe()
  const manager = hasPermission(me, 'events:write')
  const search = route.useSearch()
  const navigate = route.useNavigate()
  const today = todayInDhaka()
  const month = search.month ?? monthOf(today)
  const range = gridRange(month)
  const q = useQuery(eventsQuery({ ...range, ...(search.category ? { category: search.category } : {}) }))
  const [editing, setEditing] = useState<Editing>(null)
  const [viewing, setViewing] = useState<SchoolEvent | null>(null)

  const go = (patch: Partial<typeof search>) => void navigate({ to: '.', search: { ...search, ...patch } })
  const weeks = monthGrid(month)
  const events = q.data ?? []
  const agenda = eventsInMonth(events, month)

  return (
    <>
      <PageHeader
        title={t('events.title')}
        description={manager ? t('events.descriptionManager') : t('events.description')}
        actions={
          manager && (
            <Button onClick={() => setEditing({ day: monthOf(today) === month ? today : `${month}-01` })}>
              <Plus className="size-4" aria-hidden />
              {t('events.add')}
            </Button>
          )
        }
      />

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="icon"
            aria-label={t('events.prevMonth')}
            onClick={() => go({ month: shiftMonth(month, -1) })}
          >
            <ChevronLeft className="size-4" aria-hidden />
          </Button>
          <h2 className="min-w-40 text-center text-lg font-semibold" aria-live="polite">
            {formatMonth(month, lang)}
          </h2>
          <Button
            variant="outline"
            size="icon"
            aria-label={t('events.nextMonth')}
            onClick={() => go({ month: shiftMonth(month, 1) })}
          >
            <ChevronRight className="size-4" aria-hidden />
          </Button>
          <Button variant="ghost" onClick={() => go({ month: undefined })} disabled={month === monthOf(today)}>
            {t('events.thisMonth')}
          </Button>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <span>{t('events.category')}</span>
          <NativeSelect
            value={search.category ?? ''}
            onChange={(e) => go({ category: (e.target.value || undefined) as typeof search.category })}
          >
            <option value="">{t('events.allCategories')}</option>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {t(`events.categories.${c}`)}
              </option>
            ))}
          </NativeSelect>
        </label>
      </div>

      {q.error ? (
        <ErrorState onRetry={() => void q.refetch()} />
      ) : q.isPending ? (
        <Skeleton className="h-96 w-full rounded-lg" aria-busy="true" />
      ) : (
        <div className="space-y-6">
          {/* The month grid needs width; phones get the agenda list below only. */}
          <div className="hidden overflow-hidden rounded-lg border md:block">
            <table className="w-full table-fixed border-collapse text-sm">
              <caption className="sr-only">{formatMonth(month, lang)}</caption>
              <thead>
                <tr className="bg-muted/50">
                  {WEEKDAYS.map((wd) => (
                    <th key={wd} scope="col" className="px-2 py-1.5 text-xs font-medium text-muted-foreground">
                      {new Intl.DateTimeFormat(lang === 'bn' ? 'bn-BD' : 'en-GB', {
                        weekday: 'short',
                        timeZone: 'UTC',
                      }).format(new Date(`${weekdayDate(wd)}T00:00:00Z`))}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {weeks.map((week) => (
                  <tr key={week[0]!.date}>
                    {week.map((d) => {
                      const dayEvents = eventsOn(events, d.date)
                      const isToday = d.date === today
                      return (
                        <td
                          key={d.date}
                          className={cn(
                            'group h-28 border-t border-l align-top first:border-l-0',
                            !d.inMonth && 'bg-muted/30 text-muted-foreground',
                          )}
                        >
                          <div className="flex items-center justify-between px-1.5 pt-1">
                            <span
                              className={cn(
                                'flex size-6 items-center justify-center rounded-full text-xs tabular-nums',
                                isToday && 'bg-primary font-semibold text-primary-foreground',
                              )}
                              aria-label={formatDate(d.date, lang)}
                              aria-current={isToday ? 'date' : undefined}
                            >
                              {localizeDigits(Number(d.date.slice(8)), lang)}
                            </span>
                            {manager && (
                              <button
                                type="button"
                                className="rounded p-0.5 text-muted-foreground opacity-0 group-hover:opacity-100 hover:bg-muted focus-visible:opacity-100"
                                aria-label={t('events.addOn', { date: formatDate(d.date, lang) })}
                                onClick={() => setEditing({ day: d.date })}
                              >
                                <Plus className="size-3.5" aria-hidden />
                              </button>
                            )}
                          </div>
                          <ul className="space-y-0.5 px-1 pb-1">
                            {dayEvents.slice(0, 3).map((e) => (
                              <li key={e.id}>
                                <button
                                  type="button"
                                  onClick={() => setViewing(e)}
                                  className={cn(
                                    'w-full truncate rounded border px-1 py-0.5 text-left text-xs',
                                    CATEGORY_STYLE[e.category],
                                  )}
                                >
                                  {!e.all_day && e.start_date === d.date && e.start_time && (
                                    <span className="tabular-nums">{localizeDigits(e.start_time, lang)} </span>
                                  )}
                                  {e.title}
                                </button>
                              </li>
                            ))}
                            {dayEvents.length > 3 && (
                              <li className="px-1 text-xs text-muted-foreground">
                                {t('events.more', { n: localizeDigits(dayEvents.length - 3, lang) })}
                              </li>
                            )}
                          </ul>
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <section aria-label={t('events.agenda')} className="space-y-2">
            <h2 className="font-medium">{t('events.agenda')}</h2>
            {agenda.length === 0 ? (
              <EmptyState
                icon={CalendarDays}
                title={t('events.emptyTitle')}
                description={search.category ? t('events.emptyFiltered') : t('events.empty')}
              />
            ) : (
              <Agenda events={agenda} onSelect={setViewing} />
            )}
          </section>
        </div>
      )}

      <EventDetails
        event={viewing}
        manager={manager}
        onOpenChange={(open) => !open && setViewing(null)}
        onEdit={(e) => {
          setViewing(null)
          setEditing({ event: e, day: e.start_date })
        }}
      />
      <EventFormDialog
        open={editing !== null}
        onOpenChange={(open) => !open && setEditing(null)}
        event={editing?.event}
        day={editing?.day ?? today}
      />
    </>
  )
}

function Agenda({ events, onSelect }: { events: SchoolEvent[]; onSelect: (e: SchoolEvent) => void }) {
  const when = useEventWhen()
  return (
    <ul className="divide-y rounded-lg border">
      {events.map((e) => (
        <li key={e.id}>
          <button
            type="button"
            onClick={() => onSelect(e)}
            className="flex w-full flex-wrap items-start justify-between gap-2 px-4 py-2 text-left text-sm hover:bg-muted/50"
          >
            <span className="flex flex-col">
              <span className="font-medium">{e.title}</span>
              <span className="text-xs text-muted-foreground">
                {when(e)}
                {e.location && ` · ${e.location}`}
              </span>
            </span>
            <CategoryBadge category={e.category} />
          </button>
        </li>
      ))}
    </ul>
  )
}

/** One event: when, where, for whom; edit and delete for managers. */
function EventDetails({
  event,
  manager,
  onOpenChange,
  onEdit,
}: {
  event: SchoolEvent | null
  manager: boolean
  onOpenChange: (open: boolean) => void
  onEdit: (e: SchoolEvent) => void
}) {
  const { t } = useTranslation()
  const when = useEventWhen()
  const audience = useEventAudience()
  const remove = useDeleteEvent()
  const errs = useEventsError()
  const [confirming, setConfirming] = useState(false)
  return (
    <>
      <Dialog open={event !== null && !confirming} onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-md">
          {event && (
            <>
              <DialogHeader>
                <div>
                  <CategoryBadge category={event.category} />
                </div>
                <DialogTitle>{event.title}</DialogTitle>
                <DialogDescription>{when(event)}</DialogDescription>
              </DialogHeader>
              <dl className="space-y-2 text-sm">
                {event.location && (
                  <div className="flex items-center gap-2">
                    <dt className="sr-only">{t('events.form.location')}</dt>
                    <MapPin className="size-4 text-muted-foreground" aria-hidden />
                    <dd>{event.location}</dd>
                  </div>
                )}
                <div className="flex items-center gap-2">
                  <dt className="sr-only">{t('events.form.audience')}</dt>
                  <Users className="size-4 text-muted-foreground" aria-hidden />
                  <dd>{audience(event)}</dd>
                </div>
              </dl>
              {event.description && <p className="text-sm whitespace-pre-line">{event.description}</p>}
              {manager && (
                <DialogFooter>
                  <Button variant="outline" onClick={() => setConfirming(true)}>
                    <Trash2 className="size-4" aria-hidden />
                    {t('common.delete')}
                  </Button>
                  <Button onClick={() => onEdit(event)}>
                    <Pencil className="size-4" aria-hidden />
                    {t('common.edit')}
                  </Button>
                </DialogFooter>
              )}
            </>
          )}
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={confirming}
        onOpenChange={(open) => {
          setConfirming(open)
          if (!open) onOpenChange(false)
        }}
        title={t('events.deleteTitle')}
        description={event ? t('events.deleteHint', { title: event.title }) : undefined}
        confirmLabel={t('common.delete')}
        destructive
        onConfirm={async () => {
          if (!event) return
          try {
            await remove.mutateAsync(event.id)
            toast.success(t('events.deleted'))
          } catch (err) {
            toast.error(errs.message(err))
            throw err
          }
        }}
      />
    </>
  )
}
