import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import {
  CalendarClock,
  CalendarDays,
  ClipboardCheck,
  Clock,
  MapPin,
  NotebookPen,
  School,
  UserRound,
  Users,
} from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { ErrorState } from '@/components/common/error-state'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { STATUS_STYLE } from '@/features/attendance/status-style'
import { NoticeList } from '@/features/notices/components/notice-bits'
import { StaffAvatar } from '@/features/staff/components/staff-avatar'
import { formatDate, formatDayDate } from '@/lib/format/dates'
import { localizeDigits } from '@/lib/format/numerals'
import { formatPercent } from '@/lib/format/percent'
import { cn } from '@/lib/utils'

import { teacherDashboardQuery, type TeacherDashboard } from '../api'
import { marksLeft, subjectNames, todayClasses } from '../teacher'
import { Panel, SeeAll, Stat, UpcomingEvents } from './dashboard-bits'

/** The Teacher panel dashboard; `fallback` for a login without a staff record (404 not_staff). */
export function TeacherDashboardView({ fallback }: { fallback: ReactNode }) {
  const q = useQuery(teacherDashboardQuery)
  if (q.error) return <ErrorState onRetry={() => void q.refetch()} />
  if (q.isPending) return <Skeleton className="h-72 w-full rounded-lg" aria-busy="true" />
  if (q.data === null) return fallback
  return <TeacherDay d={q.data} />
}

function TeacherDay({ d }: { d: TeacherDashboard }) {
  const { t, i18n } = useTranslation()
  const n = (v: number) => localizeDigits(v, i18n.language)
  const students = d.sections.reduce((sum, s) => sum + s.enrolled, 0)
  const left = marksLeft(d.pending_marks)
  return (
    <div className="space-y-8">
      <Welcome d={d} />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat icon={CalendarClock} label={t('dashboard.teacher.classesToday')} value={n(d.today_classes.length)} />
        <Stat icon={School} label={t('dashboard.teacher.mySections')} value={n(d.sections.length)} />
        <Stat icon={Users} label={t('dashboard.teacher.myStudents')} value={n(students)} />
        <Stat
          icon={NotebookPen}
          label={t('dashboard.teacher.marksLeft')}
          value={n(left)}
          hint={t('dashboard.teacher.marksLeftHint', { subjects: n(d.pending_marks.length) })}
          tone={left > 0 ? 'bad' : undefined}
        />
      </div>

      <div className="grid gap-8 lg:grid-cols-2">
        <TodayRoutine d={d} />
        <MonthAttendance rows={d.attendance_month} />
      </div>

      <SectionsToday sections={d.sections} />

      <div className="grid gap-8 lg:grid-cols-2">
        <PendingMarks rows={d.pending_marks} />
        <UpcomingExams exams={d.upcoming_exams} />
      </div>

      <div className="grid gap-8 lg:grid-cols-2">
        <Panel title={t('notices.board.title')} action={<SeeAll to="/notices">{t('dashboard.allNotices')}</SeeAll>}>
          <NoticeList notices={d.notices} />
        </Panel>
        <UpcomingEvents events={d.upcoming_events} />
      </div>
    </div>
  )
}

/** Photo, name, designation, ID and subjects, with shortcuts to My Profile and My Classes. */
function Welcome({ d }: { d: TeacherDashboard }) {
  const { t } = useTranslation()
  const subjects = subjectNames(d.subjects)
  return (
    <Card>
      <CardContent className="flex flex-wrap items-center gap-4">
        <StaffAvatar
          staffId={d.staff.id}
          name={d.staff.full_name}
          hasPhoto={d.staff.has_photo}
          className="size-16"
          fallbackClassName="text-lg"
        />
        <div className="min-w-0 flex-1 space-y-1">
          <p className="text-lg font-semibold">{t('dashboard.teacher.welcome', { name: d.staff.full_name })}</p>
          <p className="flex flex-wrap gap-x-2 text-sm text-muted-foreground">
            {d.staff.designation && <span>{d.staff.designation}</span>}
            <span>
              {t('dashboard.teacher.staffId')}: <span className="font-mono">{d.staff.employee_code}</span>
            </span>
          </p>
          {subjects.length > 0 && (
            <p className="text-sm">
              <span className="text-muted-foreground">{t('dashboard.teacher.subjects')}:</span> {subjects.join(', ')}
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline" size="sm">
            <Link to="/profile">
              <UserRound className="size-4" aria-hidden />
              {t('nav.myProfile')}
            </Link>
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link to="/my-classes">
              <School className="size-4" aria-hidden />
              {t('nav.myClasses')}
            </Link>
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}

/** Today's periods in order; the next one highlighted, finished ones dimmed. */
function TodayRoutine({ d }: { d: TeacherDashboard }) {
  const { t, i18n } = useTranslation()
  const lang = i18n.language
  const rows = todayClasses(d)
  const next = d.next_class
  return (
    <Panel
      title={t('dashboard.teacher.todayClasses')}
      action={<SeeAll to="/timetable">{t('dashboard.teacher.fullRoutine')}</SeeAll>}
    >
      {rows.length === 0 ? (
        <p className="rounded-lg border p-4 text-sm text-muted-foreground">{t('dashboard.teacher.noClassesToday')}</p>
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
                <span className="text-muted-foreground">
                  {' '}
                  · {e.class_name} · {e.section_name}
                </span>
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
      {next && next.date !== d.date && (
        <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
          <Clock className="size-4" aria-hidden />
          {t('dashboard.teacher.nextClassOn', {
            day: formatDayDate(next.date, lang),
            time: localizeDigits(next.entry.start_time, lang),
            subject: next.entry.subject_name,
            section: `${next.entry.class_name} · ${next.entry.section_name}`,
          })}
        </p>
      )}
    </Panel>
  )
}

/** This month's attendance rate per section (the API's percentage). */
function MonthAttendance({ rows }: { rows: TeacherDashboard['attendance_month'] }) {
  const { t, i18n } = useTranslation()
  return (
    <Panel
      title={t('dashboard.teacher.monthAttendance')}
      action={<SeeAll to="/attendance/monthly">{t('dashboard.teacher.monthlyReport')}</SeeAll>}
    >
      {rows.length === 0 ? (
        <p className="rounded-lg border p-4 text-sm text-muted-foreground">{t('dashboard.teacher.noSections')}</p>
      ) : (
        <ul className="space-y-3 rounded-lg border p-4">
          {rows.map((r) => {
            const label = `${r.class_name} · ${r.section_name}`
            return (
              <li key={r.section_id} className="space-y-1">
                <div className="flex items-center justify-between gap-2 text-sm">
                  <span>{label}</span>
                  <span className="font-medium tabular-nums">{formatPercent(r.percentage, i18n.language)}</span>
                </div>
                <div
                  className="h-2 overflow-hidden rounded-full bg-muted"
                  role="meter"
                  aria-label={t('dashboard.teacher.monthAttendanceOf', { section: label })}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={r.percentage ?? 0}
                >
                  <div className="h-full rounded-full bg-primary" style={{ width: `${r.percentage ?? 0}%` }} />
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </Panel>
  )
}

/** Each section's register for today: marked (with counts) or still to mark. */
function SectionsToday({ sections }: { sections: TeacherDashboard['sections'] }) {
  const { t, i18n } = useTranslation()
  const n = (v: number) => localizeDigits(v, i18n.language)
  const toMark = sections.filter((s) => !s.attendance_marked).length
  return (
    <Panel
      title={t('dashboard.teacher.sections')}
      action={
        toMark > 0 ? (
          <Badge variant="destructive">{t('dashboard.teacher.toMark', { sections: n(toMark) })}</Badge>
        ) : undefined
      }
    >
      {sections.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('dashboard.teacher.noSections')}</p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {sections.map((s) => (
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
          ))}
        </ul>
      )}
    </Panel>
  )
}

/** Exam subjects of the teacher's sections whose marks are not all in, each linking to its grid. */
function PendingMarks({ rows }: { rows: TeacherDashboard['pending_marks'] }) {
  const { t, i18n } = useTranslation()
  const n = (v: number) => localizeDigits(v, i18n.language)
  return (
    <Panel title={t('dashboard.teacher.marksOpen')} action={<SeeAll to="/exams">{t('exams.title')}</SeeAll>}>
      {rows.length === 0 ? (
        <p className="rounded-lg border p-4 text-sm text-muted-foreground">{t('dashboard.teacher.noPendingMarks')}</p>
      ) : (
        <ul className="divide-y rounded-lg border">
          {rows.map((r) => (
            <li
              key={`${r.exam_subject_id}-${r.section_id}`}
              className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-sm"
            >
              <span className="min-w-0">
                <span className="font-medium">{r.subject_name}</span>{' '}
                <span className="text-muted-foreground">
                  · {r.class_name} · {r.section_name} · {r.exam_name}
                </span>
                <span className="block text-xs text-muted-foreground">
                  {t('dashboard.teacher.entered', { entered: n(r.entered), expected: n(r.expected) })}
                </span>
              </span>
              <Button asChild size="sm" variant="outline">
                <Link
                  to="/exams/$examId/marks"
                  params={{ examId: r.exam_id }}
                  search={{ subject_id: r.subject_id, section_id: r.section_id }}
                  aria-label={t('dashboard.teacher.enterMarksFor', {
                    subject: r.subject_name,
                    section: `${r.class_name} · ${r.section_name}`,
                  })}
                >
                  <NotebookPen className="size-4" aria-hidden />
                  {t('exams.actions.enterMarks')}
                </Link>
              </Button>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  )
}

/** The next exams of the teacher's classes (by start date). */
function UpcomingExams({ exams }: { exams: TeacherDashboard['upcoming_exams'] }) {
  const { t, i18n } = useTranslation()
  const lang = i18n.language
  return (
    <Panel title={t('dashboard.teacher.upcomingExams')} action={<SeeAll to="/exams">{t('exams.title')}</SeeAll>}>
      {exams.length === 0 ? (
        <p className="rounded-lg border p-4 text-sm text-muted-foreground">{t('dashboard.teacher.noUpcomingExams')}</p>
      ) : (
        <ul className="divide-y rounded-lg border">
          {exams.map((e) => (
            <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-sm">
              <span className="min-w-0">
                <Link to="/exams/$examId" params={{ examId: e.id }} className="font-medium hover:underline">
                  {e.name}
                </Link>{' '}
                <span className="text-muted-foreground">· {e.class_name}</span>
                {e.start_date && (
                  <span className="flex items-center gap-1 text-xs text-muted-foreground">
                    <CalendarDays className="size-3" aria-hidden />
                    {e.end_date && e.end_date !== e.start_date
                      ? `${formatDate(e.start_date, lang)} – ${formatDate(e.end_date, lang)}`
                      : formatDate(e.start_date, lang)}
                  </span>
                )}
              </span>
              <Badge variant={e.status === 'published' ? 'secondary' : 'outline'}>
                {t(`dashboard.teacher.examStatus.${e.status}`)}
              </Badge>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  )
}
