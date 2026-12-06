import { useQuery } from '@tanstack/react-query'
import { getRouteApi } from '@tanstack/react-router'
import { Clock } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { ErrorState } from '@/components/common/error-state'
import { PageHeader } from '@/components/common/page-header'
import { Skeleton } from '@/components/ui/skeleton'
import { TimetableGrid } from '@/features/timetable/components/timetable-grid'
import { formatDayDate } from '@/lib/format/dates'
import { localizeDigits } from '@/lib/format/numerals'

import { childRoutineQuery, parentMeQuery, pickChild, type ChildRoutine, type ParentChild } from '../api'
import { ChildSwitcher, EnrollmentLine, NoChildren, NotEnrolled } from './parent-bits'

const route = getRouteApi('/_portal/portal/routine')

/** /portal/routine?student=: a child's weekly class routine with the next class. */
export function ChildRoutinePage() {
  const { t } = useTranslation()
  const search = route.useSearch()
  const navigate = route.useNavigate()
  const me = useQuery(parentMeQuery)
  const child = me.data ? pickChild(me.data.children, search.student) : undefined
  return (
    <>
      <PageHeader title={t('nav.routine')} description={t('parent.routine.hint')} />
      {me.error ? (
        <ErrorState onRetry={() => void me.refetch()} />
      ) : me.isPending ? (
        <Skeleton className="h-72 w-full rounded-lg" aria-busy="true" />
      ) : !child ? (
        <NoChildren />
      ) : (
        <>
          <ChildSwitcher
            kids={me.data.children}
            selectedId={child.id}
            onSelect={(id) => void navigate({ search: { student: id } })}
          />
          <Routine child={child} />
        </>
      )}
    </>
  )
}

function Routine({ child }: { child: ParentChild }) {
  const q = useQuery(childRoutineQuery(child.id))
  if (q.error) return <ErrorState onRetry={() => void q.refetch()} />
  if (q.isPending) return <Skeleton className="h-64 w-full rounded-lg" aria-busy="true" />
  if (q.data === null) return <NotEnrolled name={child.full_name} />
  return <RoutineView r={q.data} child={child} />
}

function RoutineView({ r, child }: { r: ChildRoutine; child: ParentChild }) {
  const { t, i18n } = useTranslation()
  const lang = i18n.language
  const next = r.next_class
  return (
    <div className="space-y-4">
      <div className="min-w-0">
        <h2 className="font-medium">
          {child.full_name} · {r.name}
        </h2>
        <EnrollmentLine enrollment={r.enrollment} />
      </div>
      {next && (
        <p className="flex flex-wrap items-center gap-1.5 rounded-lg border bg-primary/5 p-3 text-sm">
          <Clock className="size-4" aria-hidden />
          {t('parent.routine.next', {
            day: next.date === r.date ? t('parent.routine.todayWord') : formatDayDate(next.date, lang),
            time: localizeDigits(next.entry.start_time, lang),
            subject: next.entry.subject_name,
            teacher: next.entry.staff_name,
          })}
        </p>
      )}
      {r.entries.length === 0 ? (
        <p className="rounded-lg border p-4 text-sm text-muted-foreground">{t('parent.routine.empty')}</p>
      ) : (
        // The same grid the office uses, read-only: a row per day, a column per period.
        <TimetableGrid
          editable={false}
          view={{
            academic_year_id: r.enrollment.academic_year_id,
            kind: 'section',
            id: r.enrollment.section_id,
            name: r.name,
            days: r.days,
            periods: r.periods,
            entries: r.entries,
          }}
        />
      )}
    </div>
  )
}
