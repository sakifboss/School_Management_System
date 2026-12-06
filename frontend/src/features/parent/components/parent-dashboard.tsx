import { useQuery } from '@tanstack/react-query'
import { getRouteApi, Link } from '@tanstack/react-router'
import {
  CalendarClock,
  CalendarDays,
  ClipboardCheck,
  Clock,
  IdCard,
  MapPin,
  Phone,
  UserRound,
  Users,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { ErrorState } from '@/components/common/error-state'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { Panel, SeeAll, Stat } from '@/features/dashboard/components/dashboard-bits'
import { todayClasses } from '@/features/dashboard/teacher'
import { StudentAvatar } from '@/features/students/components/student-avatar'
import { formatDayDate } from '@/lib/format/dates'
import { initials } from '@/lib/format/initials'
import { localizeDigits } from '@/lib/format/numerals'
import { formatPercent } from '@/lib/format/percent'
import { cn } from '@/lib/utils'

import { parentDashboardQuery, type ChildDashboard, type ParentDashboard } from '../api'
import {
  ChildSwitcher,
  EnrollmentLine,
  NoChildren,
  ParentEvents,
  ParentNotices,
  SummaryCard,
  TodayStatus,
} from './parent-bits'

const route = getRouteApi('/_portal/portal/')

/** Parents panel home: the guardian, a child switcher and the chosen child's day. */
export function ParentDashboardView() {
  const { student } = route.useSearch()
  const navigate = route.useNavigate()
  const q = useQuery(parentDashboardQuery(student))
  if (q.error) return <ErrorState onRetry={() => void q.refetch()} />
  if (q.isPending) return <Skeleton className="h-72 w-full rounded-lg" aria-busy="true" />
  const d = q.data
  return (
    <div className="space-y-6">
      <Welcome d={d} />
      {d.child === null ? (
        <NoChildren />
      ) : (
        <>
          <ChildSwitcher
            kids={d.children}
            selectedId={d.student_id ?? undefined}
            onSelect={(id) => void navigate({ search: { student: id } })}
          />
          <ChildDay c={d.child} kids={d.children} />
        </>
      )}
    </div>
  )
}

/** The guardian's name, phone and how many children they follow. */
function Welcome({ d }: { d: ParentDashboard }) {
  const { t, i18n } = useTranslation()
  return (
    <Card>
      <CardContent className="flex flex-wrap items-center gap-4">
        <Avatar className="size-14">
          <AvatarFallback className="text-lg font-medium">{initials(d.guardian.full_name)}</AvatarFallback>
        </Avatar>
        <div className="min-w-0 flex-1 space-y-1">
          <h1 className="text-lg font-semibold">{t('parent.welcome', { name: d.guardian.full_name })}</h1>
          <p className="flex flex-wrap gap-x-3 text-sm text-muted-foreground">
            <span className="inline-flex items-center gap-1">
              <Phone className="size-3.5" aria-hidden />
              {d.guardian.phone}
            </span>
            <span className="inline-flex items-center gap-1">
              <Users className="size-3.5" aria-hidden />
              {t('parent.childrenCount', { children: localizeDigits(d.children.length, i18n.language) })}
            </span>
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline" size="sm">
            <Link to="/portal/children">
              <Users className="size-4" aria-hidden />
              {t('nav.myChildren')}
            </Link>
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link to="/portal/profile">
              <UserRound className="size-4" aria-hidden />
              {t('nav.myProfile')}
            </Link>
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}

function ChildDay({ c, kids }: { c: ChildDashboard; kids: ParentDashboard['children'] }) {
  const { t, i18n } = useTranslation()
  const n = (v: number) => localizeDigits(v, i18n.language)
  const kid = kids.find((k) => k.id === c.student.id)
  const search = { student: c.student.id }
  return (
    <>
      <Card>
        <CardContent className="flex flex-wrap items-center gap-4">
          <StudentAvatar
            studentId={c.student.id}
            name={c.student.full_name}
            hasPhoto={c.student.has_photo}
            className="size-16"
            fallbackClassName="text-lg"
          />
          <div className="min-w-0 flex-1 space-y-1">
            <h2 className="text-lg font-semibold">{c.student.full_name}</h2>
            <p className="inline-flex items-center gap-1 text-sm text-muted-foreground">
              <IdCard className="size-3.5" aria-hidden />
              {t('parent.studentId')}: <span className="font-mono">{c.student.student_code}</span>
            </p>
            <EnrollmentLine enrollment={c.enrollment} />
          </div>
          <div className="flex flex-col items-start gap-2 sm:items-end">
            {c.enrollment && <TodayStatus status={c.today_status} />}
            {kid && (
              <Button asChild variant="outline" size="sm">
                <Link to="/portal/children/$studentId" params={{ studentId: kid.id }}>
                  {t('parent.viewProfile')}
                </Link>
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      {c.enrollment && (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Stat
              icon={ClipboardCheck}
              label={t('parent.stats.month')}
              value={formatPercent(c.attendance_month.counts.percentage, i18n.language)}
              hint={t('parent.stats.present', {
                present: n(c.attendance_month.counts.present + c.attendance_month.counts.late),
                marked: n(c.attendance_month.counts.marked),
              })}
            />
            <Stat
              icon={CalendarDays}
              label={t('parent.stats.year')}
              value={formatPercent(c.attendance_year.counts.percentage, i18n.language)}
            />
            <Stat
              icon={ClipboardCheck}
              label={t('parent.stats.absent')}
              value={n(c.attendance_month.counts.absent)}
              tone={c.attendance_month.counts.absent > 0 ? 'bad' : undefined}
            />
            <Stat icon={CalendarClock} label={t('parent.stats.classesToday')} value={n(c.today_classes.length)} />
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <TodayRoutine c={c} />
            <Panel
              title={t('parent.attendance.thisMonth')}
              action={
                <SeeAll to="/portal/attendance" search={search}>
                  {t('parent.attendance.details')}
                </SeeAll>
              }
            >
              <SummaryCard title={t('parent.attendance.thisMonth')} summary={c.attendance_month} />
            </Panel>
          </div>
        </>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title={t('parent.notices')}>
          <ParentNotices notices={c.notices} />
        </Panel>
        <Panel title={t('events.upcoming.title')}>
          <ParentEvents events={c.upcoming_events} />
        </Panel>
      </div>
    </>
  )
}

/** Today's classes in order; the next one highlighted, finished ones dimmed. */
function TodayRoutine({ c }: { c: ChildDashboard }) {
  const { t, i18n } = useTranslation()
  const lang = i18n.language
  const rows = todayClasses(c)
  const next = c.next_class
  return (
    <Panel
      title={t('parent.routine.today')}
      action={
        <SeeAll to="/portal/routine" search={{ student: c.student.id }}>
          {t('parent.routine.full')}
        </SeeAll>
      }
    >
      {rows.length === 0 ? (
        <p className="rounded-lg border p-4 text-sm text-muted-foreground">{t('parent.routine.noClassesToday')}</p>
      ) : (
        <ol className="divide-y rounded-lg border">
          {rows.map((e) => (
            <li
              key={e.id}
              className={cn(
                'flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2.5 text-sm',
                e.next && 'bg-primary/5',
                e.done && 'text-muted-foreground',
              )}
              aria-current={e.next ? 'time' : undefined}
            >
              <span className="w-28 shrink-0 tabular-nums">
                {localizeDigits(e.start_time, lang)}–{localizeDigits(e.end_time, lang)}
              </span>
              <span className="min-w-0 flex-1">
                <span className="font-medium">{e.subject_name}</span>
                {e.staff_name && <span className="text-muted-foreground"> · {e.staff_name}</span>}
                {e.room_name && (
                  <span className="ml-2 inline-flex items-center gap-0.5 text-xs text-muted-foreground">
                    <MapPin className="size-3" aria-hidden />
                    {e.room_name}
                  </span>
                )}
              </span>
              {e.next && <Badge>{t('dashboard.teacher.next')}</Badge>}
              {e.done && <span className="text-xs">{t('dashboard.teacher.done')}</span>}
            </li>
          ))}
        </ol>
      )}
      {next && next.date !== c.date && (
        <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
          <Clock className="size-4" aria-hidden />
          {t('parent.routine.nextOn', {
            day: formatDayDate(next.date, lang),
            time: localizeDigits(next.entry.start_time, lang),
            subject: next.entry.subject_name,
          })}
        </p>
      )}
    </Panel>
  )
}
