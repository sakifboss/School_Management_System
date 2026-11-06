import { useMutation, useQuery } from '@tanstack/react-query'
import { getRouteApi } from '@tanstack/react-router'
import { CalendarDays, FileDown, Info, Loader2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { EmptyState } from '@/components/common/empty-state'
import { ErrorState } from '@/components/common/error-state'
import { SelectField } from '@/components/common/select-field'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useMe } from '@/features/auth/api'
import { teachersQuery } from '@/features/staff/api'
import { defaultSection, myStaffQuery, useMySections } from '@/features/staff/my-sections'
import { hasPermission } from '@/lib/auth/permissions'

import { downloadTimetablePdf, roomsQuery, timetableQuery, type ViewFilter } from '../api'
import { useTimetableError } from '../errors'
import { TimetableGrid } from './timetable-grid'

const route = getRouteApi('/_app/timetable/')
const KINDS = ['section', 'teacher', 'room'] as const
type Kind = (typeof KINDS)[number]

/**
 * /timetable?section_id= | staff_id= | room_id=: one routine at a time.
 * Without one in the URL a teacher sees their own week, everyone else the
 * first section they work with.
 */
export function TimetablePage() {
  const { t } = useTranslation()
  const search = route.useSearch()
  const navigate = route.useNavigate()
  const { data: me } = useMe()
  const canEdit = hasPermission(me, 'timetable:write')
  const canListStaff = hasPermission(me, 'staff:read')
  const sections = useMySections()
  const mine = useQuery(myStaffQuery)
  const teachers = useQuery({ ...teachersQuery, enabled: canListStaff })
  const rooms = useQuery(roomsQuery)
  const errs = useTimetableError()

  // Nothing in the URL: a teacher's own week; for admins (sections:all) the first section.
  const ownWeek = !hasPermission(me, 'sections:all') ? mine.data?.id : undefined
  const firstSection = defaultSection(sections.choices)
  const filter: ViewFilter | null = search.staff_id
    ? { staff_id: search.staff_id }
    : search.room_id
      ? { room_id: search.room_id }
      : search.section_id
        ? { section_id: search.section_id }
        : ownWeek
          ? { staff_id: ownWeek }
          : firstSection
            ? { section_id: firstSection }
            : null
  const kind: Kind = filter?.staff_id ? 'teacher' : filter?.room_id ? 'room' : 'section'
  const view = useQuery({ ...timetableQuery(filter ?? {}), enabled: !!filter })

  const teacherOptions = canListStaff
    ? (teachers.data ?? []).map((s) => ({ value: s.id, label: s.full_name }))
    : mine.data
      ? [{ value: mine.data.id, label: mine.data.full_name }]
      : []
  const choose = (k: Kind, id?: string) => {
    if (k === 'section')
      return void navigate({ to: '.', search: { section_id: id ?? defaultSection(sections.choices) } })
    if (k === 'teacher') return void navigate({ to: '.', search: { staff_id: id ?? teacherOptions[0]?.value } })
    return void navigate({ to: '.', search: { room_id: id ?? rooms.data?.[0]?.id } })
  }
  const pdf = useMutation({
    mutationFn: () => downloadTimetablePdf(filter!),
    onError: (err) => toast.error(errs.message(err)),
  })

  const current = filter?.section_id ?? filter?.staff_id ?? filter?.room_id ?? ''
  const options =
    kind === 'section'
      ? sections.choices.map((c) => ({ value: c.sectionId, label: c.label }))
      : kind === 'teacher'
        ? teacherOptions
        : (rooms.data ?? []).map((r) => ({ value: r.id, label: r.name }))
  const editable = canEdit && kind === 'section' && !!view.data
  const section = sections.choices.find((c) => c.sectionId === filter?.section_id)

  return (
    <>
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-44">
          <SelectField
            label={t('timetable.show')}
            value={kind}
            options={KINDS.filter((k) => k !== 'teacher' || teacherOptions.length > 0).map((k) => ({
              value: k,
              label: t(`timetable.kind.${k}`),
            }))}
            onChange={(e) => choose(e.target.value as Kind)}
          />
        </div>
        <div className="w-64">
          <SelectField
            label={t(`timetable.kind.${kind}`)}
            value={current}
            placeholder={options.length === 0 ? t('timetable.none') : undefined}
            options={options}
            onChange={(e) => choose(kind, e.target.value)}
          />
        </div>
        <Button
          variant="outline"
          className="sm:ml-auto"
          disabled={!view.data || pdf.isPending}
          onClick={() => pdf.mutate()}
        >
          {pdf.isPending ? (
            <Loader2 className="size-4 animate-spin" aria-hidden />
          ) : (
            <FileDown className="size-4" aria-hidden />
          )}
          {t('timetable.pdf')}
        </Button>
      </div>

      {!filter ? (
        <EmptyState icon={CalendarDays} title={t('timetable.emptyTitle')} description={t('timetable.empty')} />
      ) : view.error ? (
        <ErrorState description={errs.message(view.error)} onRetry={() => void view.refetch()} />
      ) : view.isPending ? (
        <Skeleton className="h-96 w-full rounded-lg" aria-busy="true" />
      ) : view.data.periods.length === 0 ? (
        <EmptyState icon={CalendarDays} title={t('timetable.noPeriodsTitle')} description={t('timetable.noPeriods')} />
      ) : (
        <section className="space-y-3" aria-labelledby="routine-title">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <h2 id="routine-title" className="font-medium">
              {t('timetable.routineOf', { name: view.data.name })}
            </h2>
            {editable ? (
              <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <Info className="size-3.5" aria-hidden />
                {t('timetable.editHint')}
              </p>
            ) : (
              canEdit &&
              kind !== 'section' && <p className="text-xs text-muted-foreground">{t('timetable.editInSection')}</p>
            )}
          </div>
          <TimetableGrid
            key={`${view.data.kind}:${view.data.id}`}
            view={view.data}
            editable={editable}
            section={section && { id: section.sectionId, classId: section.classId, name: section.label }}
          />
        </section>
      )}
    </>
  )
}
