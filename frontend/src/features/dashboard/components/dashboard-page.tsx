import { useQuery } from '@tanstack/react-query'
import { getRouteApi, Link } from '@tanstack/react-router'
import {
  Banknote,
  BookOpen,
  BriefcaseBusiness,
  ClipboardCheck,
  GraduationCap,
  LayoutDashboard,
  NotebookPen,
  School,
  Users,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { EmptyState } from '@/components/common/empty-state'
import { ErrorState } from '@/components/common/error-state'
import { PageHeader } from '@/components/common/page-header'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { STATUS_STYLE } from '@/features/attendance/status-style'
import { ActivityList } from '@/features/activity/components/activity-bits'
import { useMe } from '@/features/auth/api'
import type { SchoolEvent } from '@/features/events/api'
import { EventList } from '@/features/events/components/event-bits'
import { noticesQuery } from '@/features/notices/api'
import { NoticeList } from '@/features/notices/components/notice-bits'
import { hasPermission } from '@/lib/auth/permissions'
import { formatDate } from '@/lib/format/dates'
import { localizeDigits } from '@/lib/format/numerals'
import { cn } from '@/lib/utils'

import { accountantDashboardQuery, adminDashboardQuery, teacherDashboardQuery, type TeacherDashboard } from '../api'
import {
  AttendanceTodayCard,
  FeesPeriodSummary,
  FeesSnapshotCards,
  Panel,
  RecentPayments,
  SeeAll,
  Stat,
} from './dashboard-bits'
import { FeePeriodForm } from './fee-period-form'

const route = getRouteApi('/_app/')

/**
 * "/": the dashboard for the user's role, picked by permission:
 * admin (dashboard:admin) → teacher (attendance:read with a staff record)
 * → accountant (fees:read) → just the notice board.
 */
export function DashboardPage() {
  const { t, i18n } = useTranslation()
  const { data: me } = useMe()
  const can = (p: string) => hasPermission(me, p)
  const kind = can('dashboard:admin')
    ? 'admin'
    : can('attendance:read')
      ? 'teacher'
      : can('fees:read')
        ? 'accountant'
        : can('notices:read')
          ? 'board'
          : 'none'
  return (
    <>
      <PageHeader
        title={t('dashboard.title')}
        description={t('dashboard.greeting', {
          name: me?.user.full_name ?? '',
          date: formatDate(new Date(), i18n.language),
        })}
      />
      {kind === 'admin' && <AdminDashboard />}
      {kind === 'teacher' && <TeacherDashboardView />}
      {kind === 'accountant' && <AccountantDashboard />}
      {kind === 'board' && <BoardOnly />}
      {kind === 'none' && (
        <EmptyState icon={LayoutDashboard} title={t('dashboard.emptyTitle')} description={t('dashboard.emptyHint')} />
      )}
    </>
  )
}

const Loading = () => <Skeleton className="h-72 w-full rounded-lg" aria-busy="true" />

function AdminDashboard() {
  const { t, i18n } = useTranslation()
  const n = (v: number) => localizeDigits(v, i18n.language)
  const { data: me } = useMe()
  const search = route.useSearch()
  const navigate = route.useNavigate()
  const q = useQuery(adminDashboardQuery(search.from && search.to ? { from: search.from, to: search.to } : {}))
  if (q.error) return <ErrorState onRetry={() => void q.refetch()} />
  if (q.isPending) return <Loading />
  const d = q.data
  return (
    <div className="space-y-8">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <Stat icon={Users} label={t('dashboard.admin.students')} value={n(d.active_students)} />
        <Stat
          icon={GraduationCap}
          label={t('dashboard.admin.teachers')}
          value={
            <Link to="/staff" search={{ staff_type: 'teacher' }} className="hover:underline">
              {n(d.teachers)}
            </Link>
          }
        />
        <Stat
          icon={BriefcaseBusiness}
          label={t('dashboard.admin.otherStaff')}
          value={n(d.other_staff)}
          hint={t('dashboard.admin.staffHint', { staff: n(d.active_staff) })}
        />
        <Stat
          icon={School}
          label={t('dashboard.admin.classes')}
          value={n(d.classes)}
          hint={t('dashboard.admin.sectionsHint', { sections: n(d.sections) })}
        />
        <Stat icon={BookOpen} label={t('dashboard.admin.subjects')} value={n(d.subjects)} />
        <Stat
          icon={NotebookPen}
          label={t('dashboard.admin.exams')}
          value={n(d.exams.draft + d.exams.published)}
          hint={t('dashboard.admin.examsHint', { draft: n(d.exams.draft), published: n(d.exams.published) })}
        />
      </div>
      <div className="grid gap-8 lg:grid-cols-2">
        <Panel
          title={t('dashboard.attendance.title')}
          action={<SeeAll to="/attendance/daily">{t('dashboard.attendance.report')}</SeeAll>}
        >
          <AttendanceTodayCard a={d.attendance_today} />
        </Panel>
        <Panel
          title={t('dashboard.period.title')}
          action={<SeeAll to="/fees/collections">{t('fees.tabs.collections')}</SeeAll>}
        >
          <div className="space-y-4 rounded-lg border p-4">
            <FeesPeriodSummary p={d.fees_period} />
            <FeePeriodForm
              value={{ from: d.fees_period.from, to: d.fees_period.to }}
              custom={!!search.from}
              onApply={(v) => void navigate({ to: '.', search: v })}
              onReset={() => void navigate({ to: '.', search: {} })}
            />
          </div>
        </Panel>
      </div>
      <div className="grid gap-8 lg:grid-cols-2">
        <UpcomingEvents events={d.upcoming_events} />
        <Panel title={t('notices.board.title')} action={<SeeAll to="/notices">{t('dashboard.allNotices')}</SeeAll>}>
          <NoticeList notices={d.notices} />
        </Panel>
      </div>
      {hasPermission(me, 'audit:read') && (
        <Panel
          title={t('dashboard.recentActivity')}
          action={<SeeAll to="/activity">{t('dashboard.allActivity')}</SeeAll>}
        >
          <ActivityList items={d.recent_activity} />
        </Panel>
      )}
      <Panel title={t('dashboard.fees.title')} action={<SeeAll to="/fees/dues">{t('fees.tabs.dues')}</SeeAll>}>
        <FeesSnapshotCards f={d.fees} />
      </Panel>
      <Panel
        title={t('dashboard.fees.recent')}
        action={<SeeAll to="/fees/collections">{t('fees.tabs.collections')}</SeeAll>}
      >
        <RecentPayments payments={d.fees.recent_payments} />
      </Panel>
    </div>
  )
}

/** The next few events (at most 5, from the API); hidden without events:read. */
function UpcomingEvents({ events }: { events: SchoolEvent[] }) {
  const { t } = useTranslation()
  const { data: me } = useMe()
  if (!hasPermission(me, 'events:read')) return null
  return (
    <Panel title={t('events.upcoming.title')} action={<SeeAll to="/calendar">{t('events.upcoming.all')}</SeeAll>}>
      <EventList events={events} />
    </Panel>
  )
}

function TeacherDashboardView() {
  const q = useQuery(teacherDashboardQuery)
  if (q.error) return <ErrorState onRetry={() => void q.refetch()} />
  if (q.isPending) return <Loading />
  // A login without a staff record (e.g. a librarian): just the board.
  if (q.data === null) return <BoardOnly />
  return <TeacherDay d={q.data} />
}

function TeacherDay({ d }: { d: TeacherDashboard }) {
  const { t, i18n } = useTranslation()
  const n = (v: number) => localizeDigits(v, i18n.language)
  const toMark = d.sections.filter((s) => !s.attendance_marked).length
  return (
    <div className="space-y-8">
      <Panel
        title={t('dashboard.teacher.sections')}
        action={
          toMark > 0 ? (
            <Badge variant="destructive">{t('dashboard.teacher.toMark', { sections: n(toMark) })}</Badge>
          ) : undefined
        }
      >
        {d.sections.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('dashboard.teacher.noSections')}</p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {d.sections.map((s) => {
              return (
                <li key={s.section_id} className="space-y-2 rounded-lg border p-4">
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-medium">
                      {s.class_name} · {s.section_name}
                    </span>
                    {s.class_teacher && <Badge variant="secondary">{t('dashboard.teacher.classTeacher')}</Badge>}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {t('dashboard.teacher.enrolled', { students: n(s.enrolled) })}
                  </p>
                  {s.attendance_marked ? (
                    <ul className="flex flex-wrap gap-1 text-xs" aria-label={t('dashboard.attendance.counts')}>
                      {(['present', 'absent', 'late', 'leave'] as const).map((k) => (
                        <li key={k} className={cn('rounded-md border px-1.5 py-0.5', STATUS_STYLE[k])}>
                          {t(`attendance.status.${k}`)} {n(s.counts[k])}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-sm text-amber-700 dark:text-amber-300">{t('dashboard.teacher.notMarked')}</p>
                  )}
                  <Button asChild size="sm" variant={s.attendance_marked ? 'outline' : 'default'}>
                    <Link to="/attendance" search={{ section_id: s.section_id }}>
                      <ClipboardCheck className="size-4" aria-hidden />
                      {s.attendance_marked ? t('dashboard.teacher.openRegister') : t('dashboard.teacher.markNow')}
                    </Link>
                  </Button>
                </li>
              )
            })}
          </ul>
        )}
      </Panel>

      <div className="grid gap-8 lg:grid-cols-2">
        <Panel title={t('dashboard.teacher.marksOpen')} action={<SeeAll to="/exams">{t('exams.title')}</SeeAll>}>
          {d.draft_exams.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('dashboard.teacher.noDraftExams')}</p>
          ) : (
            <ul className="divide-y rounded-lg border">
              {d.draft_exams.map((e) => (
                <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-sm">
                  <span>
                    <span className="font-medium">{e.name}</span>{' '}
                    <span className="text-muted-foreground">· {e.class_name}</span>
                  </span>
                  <Button asChild size="sm" variant="outline">
                    <Link to="/exams/$examId/marks" params={{ examId: e.id }}>
                      <NotebookPen className="size-4" aria-hidden />
                      {t('exams.actions.enterMarks')}
                    </Link>
                  </Button>
                </li>
              ))}
            </ul>
          )}
          {d.subjects.length > 0 && (
            <p className="text-xs text-muted-foreground">
              {t('dashboard.teacher.subjects')}:{' '}
              {d.subjects.map((s) => `${s.subject_name} (${s.class_name} · ${s.section_name})`).join(', ')}
            </p>
          )}
        </Panel>
        <Panel title={t('notices.board.title')} action={<SeeAll to="/notices">{t('dashboard.allNotices')}</SeeAll>}>
          <NoticeList notices={d.notices} />
        </Panel>
      </div>
      <UpcomingEvents events={d.upcoming_events} />
    </div>
  )
}

function AccountantDashboard() {
  const { t } = useTranslation()
  const q = useQuery(accountantDashboardQuery)
  if (q.error) return <ErrorState onRetry={() => void q.refetch()} />
  if (q.isPending) return <Loading />
  const d = q.data
  return (
    <div className="space-y-8">
      <div className="flex flex-wrap gap-2">
        <Button asChild>
          <Link to="/fees">
            <Banknote className="size-4" aria-hidden />
            {t('fees.tabs.collect')}
          </Link>
        </Button>
        <Button asChild variant="outline">
          <Link to="/fees/dues">{t('fees.tabs.dues')}</Link>
        </Button>
      </div>
      <Panel title={t('dashboard.fees.title')}>
        <FeesSnapshotCards f={d.fees} />
      </Panel>
      <div className="grid gap-8 lg:grid-cols-2">
        <Panel
          title={t('dashboard.fees.recent')}
          action={<SeeAll to="/fees/collections">{t('fees.tabs.collections')}</SeeAll>}
        >
          <RecentPayments payments={d.fees.recent_payments} />
        </Panel>
        <Panel title={t('notices.board.title')} action={<SeeAll to="/notices">{t('dashboard.allNotices')}</SeeAll>}>
          <NoticeList notices={d.notices} />
        </Panel>
      </div>
      <UpcomingEvents events={d.upcoming_events} />
    </div>
  )
}

function BoardOnly() {
  const { t } = useTranslation()
  const q = useQuery(noticesQuery({ page: 1, page_size: 5, view: 'board' }))
  if (q.error) return <ErrorState onRetry={() => void q.refetch()} />
  if (q.isPending) return <Loading />
  return (
    <Panel title={t('notices.board.title')} action={<SeeAll to="/notices">{t('dashboard.allNotices')}</SeeAll>}>
      <NoticeList notices={q.data.data} />
    </Panel>
  )
}
