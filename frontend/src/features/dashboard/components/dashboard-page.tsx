import { useQuery } from '@tanstack/react-query'
import { getRouteApi, Link } from '@tanstack/react-router'
import {
  Banknote,
  BookOpen,
  BriefcaseBusiness,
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
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { ActivityList } from '@/features/activity/components/activity-bits'
import { useMe } from '@/features/auth/api'
import { EmergencyCard } from '@/features/emergency/components/emergency-card'
import { noticesQuery } from '@/features/notices/api'
import { NoticeList } from '@/features/notices/components/notice-bits'
import { hasPermission } from '@/lib/auth/permissions'
import { formatDate } from '@/lib/format/dates'
import { localizeDigits } from '@/lib/format/numerals'

import { accountantDashboardQuery, adminDashboardQuery } from '../api'
import {
  AttendanceTodayCard,
  FeesPeriodSummary,
  FeesSnapshotCards,
  Panel,
  RecentPayments,
  SeeAll,
  Stat,
  UpcomingEvents,
} from './dashboard-bits'
import { FeePeriodForm } from './fee-period-form'
import { TeacherDashboardView } from './teacher-dashboard'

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
      {kind === 'teacher' && <TeacherDashboardView fallback={<BoardOnly />} />}
      {kind === 'accountant' && <AccountantDashboard />}
      {kind === 'board' && <BoardOnly />}
      {kind === 'none' && (
        <EmptyState icon={LayoutDashboard} title={t('dashboard.emptyTitle')} description={t('dashboard.emptyHint')} />
      )}
      {/* Every role's dashboard ends with the emergency numbers (hidden without emergency:read). */}
      <div className="mt-8 max-w-2xl">
        <EmergencyCard />
      </div>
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
