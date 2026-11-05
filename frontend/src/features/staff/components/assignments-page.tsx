import { useQuery } from '@tanstack/react-query'
import { getRouteApi, Link } from '@tanstack/react-router'
import { BookOpen, Info, Table2 } from 'lucide-react'
import { useCallback, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { Can } from '@/components/common/can'
import { EmptyState } from '@/components/common/empty-state'
import { ErrorState } from '@/components/common/error-state'
import { PageHeader } from '@/components/common/page-header'
import { SelectField } from '@/components/common/select-field'
import { LeaveGuard, SaveBar } from '@/components/common/unsaved-changes'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { classesQuery, classSubjectsQuery, type SchoolClass } from '@/features/academics/api'
import { useMe } from '@/features/auth/api'
import { fieldErrors } from '@/lib/api/errors'
import { hasPermission } from '@/lib/auth/permissions'
import { localizeDigits } from '@/lib/format/numerals'

import { assignmentsQuery, teachersQuery, useSetSectionAssignments } from '../api'
import { cellValue, countEdits, isEdited, savedMap, sectionBody, setCell, type Edits } from '../assignment-matrix'
import { useStaffError } from '../errors'
import { StaffTabs } from './staff-tabs'
import { TeacherSelect } from './teacher-select'
import { YearField } from './year-field'

const route = getRouteApi('/_app/staff/assignments')

/** Who teaches what: pick a year and a class, then a teacher per subject and section. */
export function AssignmentsPage() {
  const { t } = useTranslation()
  const search = route.useSearch()
  const navigate = route.useNavigate()
  const classes = useQuery(classesQuery)
  // No class in the URL: show the first one.
  const klass = classes.data?.find((c) => c.id === search.class_id) ?? classes.data?.[0]

  return (
    <>
      <PageHeader title={t('staff.title')} description={t('staff.description')} />
      <StaffTabs />
      <div className="grid gap-3 sm:grid-cols-3">
        <YearField
          value={search.academic_year_id}
          onChange={(academic_year_id) => void navigate({ to: '.', search: { ...search, academic_year_id } })}
        />
        <SelectField
          label={t('staff.assignments.class')}
          value={klass?.id ?? ''}
          options={(classes.data ?? []).map((c) => ({ value: c.id, label: c.name }))}
          onChange={(e) => void navigate({ to: '.', search: { ...search, class_id: e.target.value } })}
        />
      </div>

      {classes.error ? (
        <ErrorState onRetry={() => void classes.refetch()} />
      ) : classes.isPending ? (
        <Skeleton className="h-72 w-full rounded-lg" aria-busy="true" />
      ) : !klass ? (
        <EmptyState
          icon={Table2}
          title={t('staff.assignments.title')}
          description={t('staff.assignments.needClasses')}
        />
      ) : (
        // A new year or class starts with no unsaved edits (key resets the state).
        <Matrix key={`${search.academic_year_id ?? ''}:${klass.id}`} klass={klass} yearId={search.academic_year_id} />
      )}
    </>
  )
}

function Matrix({ klass, yearId }: { klass: SchoolClass; yearId: string | undefined }) {
  const { t, i18n } = useTranslation()
  const n = (v: number) => localizeDigits(v, i18n.language)
  const subjects = useQuery(classSubjectsQuery(klass.id))
  const assignments = useQuery(assignmentsQuery({ academic_year_id: yearId, class_id: klass.id }))
  const teachers = useQuery(teachersQuery)
  const { data: me } = useMe()
  const canWrite = hasPermission(me, 'staff:write')
  const save = useSetSectionAssignments()
  const errs = useStaffError()

  // Only unsaved edits live in state; what's saved stays in Query. The ref is
  // updated with the state so the leave guard reads the latest edits.
  const [edits, setEditsState] = useState<Edits>({})
  const editsRef = useRef<Edits>({})
  const setEdits = useCallback((next: Edits | ((e: Edits) => Edits)) => {
    const value = typeof next === 'function' ? next(editsRef.current) : next
    editsRef.current = value
    setEditsState(value)
  }, [])
  const shouldBlock = useCallback(() => countEdits(editsRef.current) > 0, [])
  const [cellErrors, setCellErrors] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)

  const saved = useMemo(() => savedMap(assignments.data), [assignments.data])
  const subjectList = subjects.data ?? []
  const subjectIds = subjectList.map((s) => s.subject_id)
  const teacherList = teachers.data ?? []

  async function saveAll() {
    setSaving(true)
    const sectionIds = Object.keys(edits)
    const results = await Promise.allSettled(
      sectionIds.map((sectionId) =>
        save.mutateAsync({ sectionId, body: sectionBody(subjectIds, saved, edits, sectionId, yearId) }),
      ),
    )
    const done = sectionIds.filter((_, i) => results[i]?.status === 'fulfilled')
    // A 422 names the rejected cell ("items.2.staff_id"): mark it.
    const nextErrors: Record<string, string> = {}
    results.forEach((r, i) => {
      if (r.status !== 'rejected') return
      for (const field of Object.keys(fieldErrors(r.reason))) {
        const m = /^items\.(\d+)\.staff_id$/.exec(field)
        const subjectId = m ? subjectIds[Number(m[1])] : undefined
        if (subjectId) nextErrors[`${sectionIds[i]}:${subjectId}`] = t('staff.assignments.cannotAssign')
      }
    })
    setCellErrors(nextErrors)
    setEdits((e) => Object.fromEntries(Object.entries(e).filter(([id]) => !done.includes(id))))
    setSaving(false)
    if (done.length > 0) toast.success(t('staff.assignments.saved', { sections: n(done.length) }))
    const failed = results.find((r) => r.status === 'rejected')
    if (failed?.status === 'rejected') toast.error(errs.message(failed.reason))
  }

  const error = subjects.error ?? assignments.error ?? teachers.error
  if (error)
    return (
      <ErrorState
        description={errs.codes[(error as { code?: string }).code ?? ''] ?? undefined}
        onRetry={() => void Promise.all([subjects.refetch(), assignments.refetch(), teachers.refetch()])}
      />
    )
  if (subjects.isPending || assignments.isPending || teachers.isPending)
    return <Skeleton className="h-72 w-full rounded-lg" aria-busy="true" />
  if (klass.sections.length === 0)
    return <EmptyState icon={Table2} title={klass.name} description={t('staff.assignments.noSections')} />
  if (subjectList.length === 0)
    return (
      <EmptyState
        icon={BookOpen}
        title={klass.name}
        description={t('staff.assignments.noSubjects')}
        action={
          <Can permission="academics:write">
            <Button asChild variant="outline">
              <Link to="/academics/class-subjects">{t('staff.assignments.chooseSubjects')}</Link>
            </Button>
          </Can>
        }
      />
    )

  const assignedIn = (sectionId: string) =>
    subjectIds.filter((sub) => cellValue(saved, edits, sectionId, sub) !== '').length

  return (
    <section className="space-y-4 pb-20">
      <div>
        <h2 className="font-medium">{t('staff.assignments.heading', { class: klass.name })}</h2>
        <p className="text-sm text-muted-foreground">{t('staff.assignments.hint')}</p>
      </div>
      {teacherList.length === 0 && (
        <p className="flex items-start gap-2 rounded-lg border bg-muted/40 p-3 text-sm">
          <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
          {t('staff.assignments.noTeachers')}
        </p>
      )}

      <div className="overflow-x-auto rounded-lg border">
        <table
          className="w-full border-collapse text-sm"
          aria-label={t('staff.assignments.matrix', { class: klass.name })}
        >
          <thead>
            <tr className="border-b bg-muted/50">
              <th scope="col" className="sticky left-0 z-10 bg-muted px-3 py-2 text-left font-medium">
                {t('staff.assignments.subject')}
              </th>
              {klass.sections.map((sec) => (
                <th key={sec.id} scope="col" className="min-w-48 px-2 py-2 text-left font-medium">
                  {t('staff.assignments.section', { section: sec.name })}
                  <span className="ml-2 text-xs font-normal text-muted-foreground">
                    {t('staff.assignments.assignedOf', { done: n(assignedIn(sec.id)), all: n(subjectIds.length) })}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {subjectList.map((s) => (
              <tr key={s.subject_id} className="border-b last:border-0">
                <th
                  scope="row"
                  className="sticky left-0 z-10 bg-background px-3 py-1.5 text-left font-normal whitespace-nowrap"
                >
                  <span className="mr-2 font-mono text-xs text-muted-foreground">{s.code}</span>
                  {s.name}
                  {s.is_optional && (
                    <span className="ml-1 text-xs text-muted-foreground">
                      ({t('academics.classSubjects.optional')})
                    </span>
                  )}
                </th>
                {klass.sections.map((sec) => {
                  const current = saved.get(`${sec.id}:${s.subject_id}`)
                  return (
                    <td key={sec.id} className="px-2 py-1.5 align-top">
                      <TeacherSelect
                        label={t('staff.assignments.cell', {
                          subject: s.name,
                          section: `${klass.name} · ${sec.name}`,
                        })}
                        teachers={teacherList}
                        value={cellValue(saved, edits, sec.id, s.subject_id)}
                        saved={current && { id: current.staff_id, name: current.staff_name }}
                        edited={isEdited(edits, sec.id, s.subject_id)}
                        error={cellErrors[`${sec.id}:${s.subject_id}`]}
                        disabled={!canWrite || saving}
                        onChange={(staffId) => setEdits((e) => setCell(e, saved, sec.id, s.subject_id, staffId))}
                      />
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <SaveBar
        count={countEdits(edits)}
        saving={saving}
        onDiscard={() => {
          setEdits({})
          setCellErrors({})
        }}
        onSave={() => void saveAll()}
        saveLabel={t('staff.assignments.saveChanges')}
      />
      <LeaveGuard when={shouldBlock} />
    </section>
  )
}
