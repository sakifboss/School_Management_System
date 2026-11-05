import { useQuery } from '@tanstack/react-query'
import { getRouteApi } from '@tanstack/react-router'
import { CheckCheck, ClipboardCheck, Info, Loader2, Lock, UsersRound } from 'lucide-react'
import { useCallback, useRef, useState, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { EmptyState } from '@/components/common/empty-state'
import { ErrorState } from '@/components/common/error-state'
import { LeaveGuard } from '@/components/common/unsaved-changes'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { defaultSection, useMySections } from '@/features/staff/my-sections'
import { formatDate, todayInDhaka } from '@/lib/format/dates'
import { localizeDigits } from '@/lib/format/numerals'
import { formatPercent } from '@/lib/format/percent'
import { cn } from '@/lib/utils'

import { registerQuery, useMarkAttendance, type AttendanceEntry } from '../api'
import { useAttendanceError } from '../errors'
import {
  allPresent,
  changeCount,
  countStatuses,
  nextStatus,
  remarksOf,
  setRemarks,
  setStatus,
  STATUS_KEYS,
  STATUSES,
  statusOf,
  toRecords,
  type Draft,
  type Status,
} from '../register'
import { STATUS_STYLE } from '../status-style'
import { DateField, SectionField } from './section-date-filters'

const route = getRouteApi('/_app/attendance/')

export function RegisterPage() {
  const { t } = useTranslation()
  const search = route.useSearch()
  const navigate = route.useNavigate()
  const today = todayInDhaka()
  const date = search.date && search.date <= today ? search.date : today
  const sections = useMySections()
  // No section in the URL: the user's class-teacher section, else the first.
  const sectionId = search.section_id ?? defaultSection(sections.choices)

  return (
    <>
      <div className="grid gap-3 sm:grid-cols-3">
        <SectionField
          choices={sections.choices}
          value={sectionId}
          onChange={(section_id) => void navigate({ to: '.', search: { ...search, section_id } })}
        />
        <DateField
          value={date}
          max={today}
          onChange={(d) => void navigate({ to: '.', search: { ...search, date: d } })}
        />
      </div>

      {sections.error ? (
        <ErrorState onRetry={() => void sections.refetch()} />
      ) : sections.isPending ? (
        <Skeleton className="h-72 w-full rounded-lg" aria-busy="true" />
      ) : !sectionId ? (
        <EmptyState
          icon={ClipboardCheck}
          title={t('attendance.register.noSectionsTitle')}
          description={t('attendance.register.noSections')}
        />
      ) : (
        // A new section or day starts with no unsaved changes.
        <Register key={`${sectionId}:${date}`} sectionId={sectionId} date={date} isToday={date === today} />
      )}
    </>
  )
}

function Register({ sectionId, date, isToday }: { sectionId: string; date: string; isToday: boolean }) {
  const { t, i18n } = useTranslation()
  const n = (v: number) => localizeDigits(v, i18n.language)
  const reg = useQuery(registerQuery(sectionId, date))
  const mark = useMarkAttendance(sectionId, date)
  const errs = useAttendanceError()

  // Only the unsaved changes live in state; the ref feeds the leave guard.
  const [draft, setDraftState] = useState<Draft>({})
  const draftRef = useRef<Draft>({})
  const setDraft = useCallback((next: Draft | ((d: Draft) => Draft)) => {
    draftRef.current = typeof next === 'function' ? next(draftRef.current) : next
    setDraftState(draftRef.current)
  }, [])
  const shouldBlock = useCallback(() => changeCount(draftRef.current) > 0, [])

  // Roving focus: the status column is one tab stop; arrows move between rows.
  const [focus, setFocus] = useState(0)
  const buttons = useRef(new Map<number, HTMLButtonElement>())
  const [announce, setAnnounce] = useState('')

  if (reg.error) return <ErrorState description={errs.message(reg.error)} onRetry={() => void reg.refetch()} />
  if (reg.isPending) return <Skeleton className="h-72 w-full rounded-lg" aria-busy="true" />

  const r = reg.data
  const entries = r.entries
  // While saving, keep focus where it is (no disabled buttons); just ignore input.
  const busy = mark.isPending
  const label = (s: Status) => t(`attendance.status.${s}`)
  const title = `${r.class_name} · ${r.section_name}`

  if (entries.length === 0)
    return <EmptyState icon={UsersRound} title={title} description={t('attendance.register.noStudents')} />

  function change(e: AttendanceEntry, status: Status) {
    if (busy) return
    setDraft((d) => setStatus(d, e, status))
    setAnnounce(t('attendance.register.announce', { name: e.full_name, status: label(status) }))
  }

  function onKey(ev: KeyboardEvent<HTMLButtonElement>, i: number) {
    const move = (to: number) => {
      ev.preventDefault()
      const next = Math.max(0, Math.min(entries.length - 1, to))
      setFocus(next)
      buttons.current.get(next)?.focus()
    }
    if (ev.key === 'ArrowDown') return move(i + 1)
    if (ev.key === 'ArrowUp') return move(i - 1)
    if (ev.key === 'Home') return move(0)
    if (ev.key === 'End') return move(entries.length - 1)
    const status = STATUS_KEYS[ev.key.toLowerCase()]
    if (status && !busy && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
      ev.preventDefault()
      change(entries[i]!, status)
      // Like a paper register: set one, go to the next student.
      if (i < entries.length - 1) move(i + 1)
    }
  }

  async function save() {
    const records = toRecords(entries, draft)
    const before = draft
    // Optimistic: the saved register (updated by the mutation) is what's
    // on screen now, so the changes are no longer "unsaved".
    setDraft({})
    try {
      await mark.mutateAsync(records)
      toast.success(t('attendance.register.saved', { section: title, date: formatDate(date, i18n.language) }))
    } catch (err) {
      setDraft(before)
      toast.error(errs.message(err))
    }
  }

  const counts = countStatuses(entries, draft)
  const changes = changeCount(draft)
  const unsavedDay = r.unmarked > 0

  return (
    <section className="space-y-4 pb-28" aria-labelledby="register-title">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 id="register-title" className="font-medium">
            {title} · {formatDate(date, i18n.language)}
          </h2>
          <p className="text-sm text-muted-foreground">
            {r.summary.marked > 0
              ? t('attendance.register.savedSummary', {
                  marked: n(r.summary.marked),
                  percent: formatPercent(r.summary.percentage, i18n.language),
                })
              : t('attendance.register.notMarked')}
          </p>
        </div>
        {r.editable && <p className="text-xs text-muted-foreground">{t('attendance.register.keys')}</p>}
      </div>

      {!r.editable ? (
        <p className="flex items-start gap-2 rounded-lg border bg-muted/40 p-3 text-sm">
          <Lock className="mt-0.5 size-4 shrink-0" aria-hidden />
          {isToday ? t('attendance.register.readOnly') : t('attendance.register.pastReadOnly')}
        </p>
      ) : (
        unsavedDay && (
          <p className="flex items-start gap-2 rounded-lg border bg-muted/40 p-3 text-sm">
            <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
            {t('attendance.register.allPresentHint')}
          </p>
        )
      )}

      <div className="overflow-x-auto rounded-lg border">
        <table
          className="w-full border-collapse text-sm"
          aria-label={t('attendance.register.table', { section: title })}
        >
          <thead>
            <tr className="border-b bg-muted/50 text-left">
              <th scope="col" className="w-16 px-3 py-2 font-medium">
                {t('attendance.register.roll')}
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                {t('attendance.register.student')}
              </th>
              <th scope="col" className="w-36 px-3 py-2 font-medium">
                {t('attendance.register.status')}
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                {t('attendance.register.remarks')}
              </th>
            </tr>
          </thead>
          <tbody>
            {entries.map((e, i) => {
              const status = statusOf(e, draft)
              const edited = draft[e.enrollment_id] !== undefined
              return (
                <tr
                  key={e.enrollment_id}
                  className={cn('border-b last:border-0', edited && 'bg-amber-50/60 dark:bg-amber-500/5')}
                >
                  <td className="px-3 py-1.5 tabular-nums">{n(e.roll)}</td>
                  <th scope="row" className="px-3 py-1.5 text-left font-normal">
                    <span className="block">{e.full_name}</span>
                    {e.full_name_bn && (
                      <span className="block text-xs text-muted-foreground" lang="bn">
                        {e.full_name_bn}
                      </span>
                    )}
                  </th>
                  <td className="px-3 py-1.5">
                    {r.editable ? (
                      <button
                        type="button"
                        ref={(el) => {
                          if (el) buttons.current.set(i, el)
                          else buttons.current.delete(i)
                        }}
                        tabIndex={focus === i ? 0 : -1}
                        aria-disabled={busy || undefined}
                        aria-label={t('attendance.register.statusOf', { name: e.full_name, status: label(status) })}
                        onFocus={() => setFocus(i)}
                        onKeyDown={(ev) => onKey(ev, i)}
                        onClick={() => change(e, nextStatus(status))}
                        className={cn(
                          'inline-flex h-9 w-28 items-center justify-center rounded-md border text-sm font-medium outline-none select-none focus-visible:ring-3 focus-visible:ring-ring/50 aria-disabled:opacity-60',
                          STATUS_STYLE[status],
                        )}
                      >
                        {label(status)}
                      </button>
                    ) : e.status ? (
                      <span
                        className={cn(
                          'inline-flex rounded-md border px-2 py-0.5 text-xs font-medium',
                          STATUS_STYLE[e.status as Status],
                        )}
                      >
                        {label(e.status as Status)}
                      </span>
                    ) : (
                      <span className="text-muted-foreground">{t('attendance.register.unmarked')}</span>
                    )}
                  </td>
                  <td className="px-3 py-1.5">
                    {r.editable ? (
                      <Input
                        aria-label={t('attendance.register.remarksFor', { name: e.full_name })}
                        value={remarksOf(e, draft)}
                        maxLength={200}
                        readOnly={busy}
                        className="h-8 min-w-40"
                        onChange={(ev) => setDraft((d) => setRemarks(d, e, ev.target.value))}
                      />
                    ) : (
                      e.remarks || <span className="text-muted-foreground">{t('common.none')}</span>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <p className="sr-only" aria-live="polite">
        {announce}
      </p>

      {r.editable && (
        <div
          role="region"
          aria-label={t('attendance.register.bar')}
          className="fixed inset-x-0 bottom-0 z-20 border-t bg-background/95 p-3 backdrop-blur md:left-(--sidebar-width)"
        >
          <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <ul className="flex flex-wrap gap-1.5 text-xs" aria-label={t('attendance.register.counts')}>
                {STATUSES.map((s) => (
                  <li key={s} className={cn('rounded-md border px-2 py-0.5 font-medium', STATUS_STYLE[s])}>
                    {label(s)} {n(counts[s])}
                  </li>
                ))}
              </ul>
              <p className="text-xs text-muted-foreground">
                {changes > 0
                  ? t('attendance.register.changes', { changes: n(changes) })
                  : unsavedDay
                    ? t('attendance.register.notSavedYet')
                    : t('attendance.register.allSaved')}
              </p>
            </div>
            <div className="flex gap-2">
              <Button variant="outline" disabled={busy} onClick={() => setDraft((d) => allPresent(entries, d))}>
                <CheckCheck className="size-4" aria-hidden />
                {t('attendance.register.allPresent')}
              </Button>
              <Button disabled={busy || (changes === 0 && !unsavedDay)} onClick={() => void save()}>
                {mark.isPending && <Loader2 className="size-4 animate-spin" aria-hidden />}
                {t('attendance.register.save')}
              </Button>
            </div>
          </div>
        </div>
      )}
      <LeaveGuard when={shouldBlock} />
    </section>
  )
}
