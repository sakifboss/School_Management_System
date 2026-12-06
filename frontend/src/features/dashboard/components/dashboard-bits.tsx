import { Link, type LinkProps } from '@tanstack/react-router'
import { ArrowRight, type LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { DateText } from '@/components/common/date-text'
import { MoneyText } from '@/components/common/money-text'
import { Card, CardContent } from '@/components/ui/card'
import { STATUS_STYLE } from '@/features/attendance/status-style'
import { useMe } from '@/features/auth/api'
import type { SchoolEvent } from '@/features/events/api'
import { EventList } from '@/features/events/components/event-bits'
import { hasPermission } from '@/lib/auth/permissions'
import { formatDate } from '@/lib/format/dates'
import { localizeDigits } from '@/lib/format/numerals'
import { formatPercent } from '@/lib/format/percent'
import { cn } from '@/lib/utils'

import type { AdminDashboard, AttendanceToday, FeesSnapshot } from '../api'

/** One big number with a label (and an optional line under it). */
export function Stat({
  label,
  value,
  hint,
  icon: Icon,
  tone,
}: {
  label: string
  value: ReactNode
  hint?: ReactNode
  icon?: LucideIcon
  tone?: 'bad'
}) {
  return (
    <Card className="py-4">
      <CardContent className="space-y-1">
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          {Icon && <Icon className="size-3.5" aria-hidden />}
          {label}
        </p>
        <p className={cn('text-2xl font-semibold tabular-nums', tone === 'bad' && 'text-destructive')}>{value}</p>
        {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      </CardContent>
    </Card>
  )
}

/** A titled dashboard block; `action` is usually a "see all" link (SeeAll). */
export function Panel({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="space-y-3" aria-label={title}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-medium">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  )
}

/** The small "All notices →" style link of a Panel (typed links: any LinkProps). */
export function SeeAll({ children, ...link }: LinkProps & { children: ReactNode }) {
  return (
    <Link {...link} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
      {children}
      <ArrowRight className="size-3.5" aria-hidden />
    </Link>
  )
}

/** Today's attendance: sections marked, the four counts and the API's percentage. */
export function AttendanceTodayCard({ a }: { a: AttendanceToday }) {
  const { t, i18n } = useTranslation()
  const n = (v: number) => localizeDigits(v, i18n.language)
  const statuses = ['present', 'absent', 'late', 'leave'] as const
  return (
    <Card>
      <CardContent className="space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <p className="text-3xl font-semibold tabular-nums">{formatPercent(a.percentage, i18n.language)}</p>
          <p className="text-sm text-muted-foreground">
            {t('dashboard.attendance.marked', { marked: n(a.sections_marked), sections: n(a.sections) })}
          </p>
        </div>
        <ul className="flex flex-wrap gap-1.5 text-xs" aria-label={t('dashboard.attendance.counts')}>
          {statuses.map((s) => (
            <li key={s} className={cn('rounded-md border px-2 py-0.5 font-medium', STATUS_STYLE[s])}>
              {t(`attendance.status.${s}`)} {n(a.counts[s])}
            </li>
          ))}
          <li className="rounded-md border px-2 py-0.5 text-muted-foreground">
            {t('dashboard.attendance.unmarked', { students: n(a.unmarked) })}
          </li>
        </ul>
      </CardContent>
    </Card>
  )
}

/** This month's billing, every outstanding due, and today's / this month's collection (all from the API). */
export function FeesSnapshotCards({ f }: { f: FeesSnapshot }) {
  const { t, i18n } = useTranslation()
  const n = (v: number) => localizeDigits(v, i18n.language)
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <Stat
        label={t('dashboard.fees.today')}
        value={<MoneyText poisha={f.collected_today.amount_poisha} />}
        hint={t('dashboard.fees.payments', { payments: n(f.collected_today.count) })}
      />
      <Stat
        label={t('dashboard.fees.month')}
        value={<MoneyText poisha={f.collected_month.amount_poisha} />}
        hint={t('dashboard.fees.payments', { payments: n(f.collected_month.count) })}
      />
      <Stat
        label={t('dashboard.fees.billedMonth')}
        value={<MoneyText poisha={f.this_month.total_poisha} />}
        hint={
          <>
            {t('dashboard.fees.dueOf')} <MoneyText poisha={f.this_month.due_poisha} />
          </>
        }
      />
      <Stat
        label={t('dashboard.fees.outstanding')}
        value={<MoneyText poisha={f.outstanding.due_poisha} />}
        hint={t('dashboard.fees.invoices', { invoices: n(f.outstanding.invoices) })}
        tone={f.outstanding.due_poisha > 0 ? 'bad' : undefined}
      />
    </div>
  )
}

/** Today's latest payments (at most 5, newest first). */
export function RecentPayments({ payments }: { payments: FeesSnapshot['recent_payments'] }) {
  const { t, i18n } = useTranslation()
  if (payments.length === 0) return <p className="text-sm text-muted-foreground">{t('dashboard.fees.noneToday')}</p>
  return (
    <ul className="divide-y rounded-lg border">
      {payments.map((p) => (
        <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-sm">
          <span className="flex flex-col">
            <span className="font-medium">{p.student_name}</span>
            <span className="text-xs text-muted-foreground">
              <span className="font-mono">{p.receipt_no}</span> · {p.class_name} · {p.section_name} ·{' '}
              {t('students.list.rollShort', { roll: localizeDigits(p.roll, i18n.language) })} ·{' '}
              <DateText value={p.paid_at} variant="datetime" />
            </span>
          </span>
          <span className="flex items-center gap-2">
            <span className="text-xs text-muted-foreground">{t(`fees.method.${p.method}`)}</span>
            <MoneyText poisha={p.amount_poisha} className="font-medium" />
          </span>
        </li>
      ))}
    </ul>
  )
}

/** Money received in a period, with the split by payment method (all from the API). */
export function FeesPeriodSummary({ p }: { p: AdminDashboard['fees_period'] }) {
  const { t, i18n } = useTranslation()
  const n = (v: number) => localizeDigits(v, i18n.language)
  const methods = Object.entries(p.by_method).filter(([, v]) => v > 0)
  return (
    <div className="space-y-2">
      <p className="text-3xl font-semibold">
        <MoneyText poisha={p.amount_poisha} />
      </p>
      <p className="text-sm text-muted-foreground">
        {t('dashboard.period.range', {
          from: formatDate(p.from, i18n.language),
          to: formatDate(p.to, i18n.language),
        })}{' '}
        · {t('dashboard.fees.payments', { payments: n(p.count) })}
      </p>
      {methods.length > 0 && (
        <ul className="flex flex-wrap gap-1.5 text-xs" aria-label={t('dashboard.period.byMethod')}>
          {methods.map(([m, v]) => (
            <li key={m} className="rounded-md border px-2 py-0.5">
              {t(`fees.method.${m}` as never)} <MoneyText poisha={v} />
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** The next few events (at most 5, from the API); hidden without events:read. */
export function UpcomingEvents({ events }: { events: SchoolEvent[] }) {
  const { t } = useTranslation()
  const { data: me } = useMe()
  if (!hasPermission(me, 'events:read')) return null
  return (
    <Panel title={t('events.upcoming.title')} action={<SeeAll to="/calendar">{t('events.upcoming.all')}</SeeAll>}>
      <EventList events={events} />
    </Panel>
  )
}
