import { CalendarDays, MapPin, Megaphone, School, Users } from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { DateText } from '@/components/common/date-text'
import { EmptyState } from '@/components/common/empty-state'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { STATUS_STYLE } from '@/features/attendance/status-style'
import type { Status } from '@/features/attendance/register'
import type { SchoolEvent } from '@/features/events/api'
import { CategoryBadge } from '@/features/events/components/event-bits'
import { useEventWhen } from '@/features/events/use-event-text'
import type { Notice } from '@/features/notices/api'
import { StudentAvatar } from '@/features/students/components/student-avatar'
import { localizeDigits } from '@/lib/format/numerals'
import { formatPercent } from '@/lib/format/percent'
import { cn } from '@/lib/utils'

import type { PanelEnrollment, PanelSummary, ParentChild } from '../api'

/** Buttons to switch between a guardian's children (nothing for one child). */
export function ChildSwitcher({
  kids,
  selectedId,
  onSelect,
}: {
  kids: readonly ParentChild[]
  selectedId: string | undefined
  onSelect: (id: string) => void
}) {
  const { t } = useTranslation()
  if (kids.length < 2) return null
  return (
    <div role="group" aria-label={t('parent.switcher')} className="flex flex-wrap gap-2">
      {kids.map((c) => {
        const on = c.id === selectedId
        return (
          <Button
            key={c.id}
            type="button"
            size="sm"
            variant={on ? 'default' : 'outline'}
            aria-pressed={on}
            className="rounded-full pl-1"
            onClick={() => onSelect(c.id)}
          >
            <StudentAvatar
              studentId={c.id}
              name={c.full_name}
              hasPhoto={c.has_photo}
              className="size-6"
              fallbackClassName="text-[10px] text-foreground"
            />
            {c.full_name}
          </Button>
        )
      })}
    </div>
  )
}

/** "Class 6 · A · Roll 1 · Session 2026" (or "not enrolled this year"). */
export function EnrollmentLine({ enrollment, className }: { enrollment: PanelEnrollment | null; className?: string }) {
  const { t, i18n } = useTranslation()
  if (!enrollment) return <p className={cn('text-sm text-muted-foreground', className)}>{t('parent.notEnrolled')}</p>
  return (
    <p className={cn('flex flex-wrap gap-x-2 text-sm text-muted-foreground', className)}>
      <span>
        {enrollment.class_name} · {enrollment.section_name}
      </span>
      <span>{t('parent.roll', { roll: localizeDigits(enrollment.roll, i18n.language) })}</span>
      <span>{t('parent.session', { year: localizeDigits(enrollment.academic_year_name, i18n.language) })}</span>
    </p>
  )
}

/** Today's register for the child: a status badge, or "not marked yet". */
export function TodayStatus({ status }: { status: string | null }) {
  const { t } = useTranslation()
  if (!status) return <Badge variant="outline">{t('parent.today.notMarked')}</Badge>
  return (
    <Badge variant="outline" className={cn('border', STATUS_STYLE[status as Status])}>
      {t('parent.today.status', { status: t(`attendance.status.${status as Status}`) })}
    </Badge>
  )
}

/** The API's percentage with present / absent / late / leave counts and a meter. */
export function SummaryCard({ title, summary, footer }: { title: string; summary: PanelSummary; footer?: ReactNode }) {
  const { t, i18n } = useTranslation()
  const n = (v: number) => localizeDigits(v, i18n.language)
  const c = summary.counts
  return (
    <div className="space-y-3 rounded-lg border p-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <p className="text-sm text-muted-foreground">{title}</p>
        <p className="text-2xl font-semibold tabular-nums">{formatPercent(c.percentage, i18n.language)}</p>
      </div>
      <div
        className="h-2 overflow-hidden rounded-full bg-muted"
        role="meter"
        aria-label={title}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={c.percentage ?? 0}
      >
        <div className="h-full rounded-full bg-primary" style={{ width: `${c.percentage ?? 0}%` }} />
      </div>
      <ul className="flex flex-wrap gap-1.5 text-xs" aria-label={t('dashboard.attendance.counts')}>
        {(['present', 'absent', 'late', 'leave'] as const).map((k) => (
          <li key={k} className={cn('rounded-md border px-2 py-0.5 font-medium', STATUS_STYLE[k])}>
            {t(`attendance.status.${k}`)} {n(c[k])}
          </li>
        ))}
        <li className="rounded-md border px-2 py-0.5 text-muted-foreground">
          {t('parent.attendance.marked', { days: n(c.marked) })}
        </li>
      </ul>
      {footer}
    </div>
  )
}

/** No child is linked to this login yet. */
export function NoChildren() {
  const { t } = useTranslation()
  return <EmptyState icon={Users} title={t('parent.noChildren.title')} description={t('parent.noChildren.hint')} />
}

/** The child has no enrollment in the active academic year. */
export function NotEnrolled({ name }: { name: string }) {
  const { t } = useTranslation()
  return (
    <EmptyState
      icon={School}
      title={t('parent.notEnrolledTitle', { name })}
      description={t('parent.notEnrolledHint')}
    />
  )
}

/**
 * Notices for the guardian. Parents have no notice board page yet (Parents
 * panel phase 3), so the whole text opens in place instead of linking.
 */
export function ParentNotices({ notices }: { notices: Notice[] }) {
  const { t } = useTranslation()
  if (notices.length === 0)
    return <EmptyState icon={Megaphone} title={t('notices.board.emptyTitle')} description={t('parent.noNotices')} />
  return (
    <ul className="divide-y rounded-lg border">
      {notices.map((n) => (
        <li key={n.id} className="px-4 py-3">
          <details className="group">
            <summary className="flex cursor-pointer list-none items-start justify-between gap-3">
              <span className="font-medium underline-offset-4 group-open:underline">{n.title}</span>
              <span className="shrink-0 text-xs text-muted-foreground">
                <DateText value={n.publish_at} />
              </span>
            </summary>
            {n.body && <p className="mt-2 text-sm whitespace-pre-line text-muted-foreground">{n.body}</p>}
          </details>
        </li>
      ))}
    </ul>
  )
}

/** Upcoming school events (no calendar page in the portal yet, so no links). */
export function ParentEvents({ events }: { events: SchoolEvent[] }) {
  const { t } = useTranslation()
  const when = useEventWhen()
  if (events.length === 0)
    return (
      <EmptyState
        icon={CalendarDays}
        title={t('events.upcoming.emptyTitle')}
        description={t('events.upcoming.empty')}
      />
    )
  return (
    <ul className="divide-y rounded-lg border">
      {events.map((e) => (
        <li key={e.id} className="flex flex-wrap items-start justify-between gap-2 px-4 py-2 text-sm">
          <span className="flex flex-col">
            <span className="font-medium">{e.title}</span>
            <span className="text-xs text-muted-foreground">
              {when(e)}
              {e.location && (
                <>
                  {' · '}
                  <MapPin className="inline size-3" aria-hidden /> {e.location}
                </>
              )}
            </span>
          </span>
          <CategoryBadge category={e.category} />
        </li>
      ))}
    </ul>
  )
}
