import { useQuery } from '@tanstack/react-query'
import { getRouteApi } from '@tanstack/react-router'
import { Info, UsersRound } from 'lucide-react'
import { useCallback, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { EmptyState } from '@/components/common/empty-state'
import { ErrorState } from '@/components/common/error-state'
import { PageHeader } from '@/components/common/page-header'
import { LeaveGuard, SaveBar } from '@/components/common/unsaved-changes'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { classesQuery } from '@/features/academics/api'
import { useMe } from '@/features/auth/api'
import { hasPermission } from '@/lib/auth/permissions'
import { localizeDigits } from '@/lib/format/numerals'

import { classTeachersQuery, teachersQuery, useRemoveClassTeacher, useSetClassTeacher } from '../api'
import { useStaffError } from '../errors'
import { StaffTabs } from './staff-tabs'
import { TeacherSelect } from './teacher-select'
import { YearField } from './year-field'

const route = getRouteApi('/_app/staff/class-teachers')

export function ClassTeachersPage() {
  const { t } = useTranslation()
  const search = route.useSearch()
  const navigate = route.useNavigate()
  return (
    <>
      <PageHeader title={t('staff.title')} description={t('staff.description')} />
      <StaffTabs />
      <div className="grid gap-3 sm:grid-cols-3">
        <YearField
          value={search.academic_year_id}
          onChange={(academic_year_id) => void navigate({ to: '.', search: { academic_year_id } })}
        />
      </div>
      {/* Another year starts with no unsaved edits. */}
      <ClassTeacherList key={search.academic_year_id ?? ''} yearId={search.academic_year_id} />
    </>
  )
}

/**
 * One row per section with its class teacher. Changes are collected and
 * saved together: a teacher -> PUT, "not assigned" -> DELETE.
 */
function ClassTeacherList({ yearId }: { yearId: string | undefined }) {
  const { t, i18n } = useTranslation()
  const classes = useQuery(classesQuery)
  const current = useQuery(classTeachersQuery(yearId))
  const teachers = useQuery(teachersQuery)
  const { data: me } = useMe()
  const canWrite = hasPermission(me, 'staff:write')
  const setTeacher = useSetClassTeacher()
  const removeTeacher = useRemoveClassTeacher()
  const errs = useStaffError()

  // Unsaved choices per section ("" = remove); the ref feeds the leave guard.
  const [edits, setEditsState] = useState<Record<string, string>>({})
  const editsRef = useRef<Record<string, string>>({})
  const setEdits = useCallback((next: (e: Record<string, string>) => Record<string, string>) => {
    editsRef.current = next(editsRef.current)
    setEditsState(editsRef.current)
  }, [])
  const shouldBlock = useCallback(() => Object.keys(editsRef.current).length > 0, [])
  const [saving, setSaving] = useState(false)

  const saved = useMemo(() => new Map((current.data ?? []).map((c) => [c.section_id, c])), [current.data])
  const rows = (classes.data ?? []).flatMap((c) => c.sections.map((s) => ({ klass: c, section: s })))
  const teacherList = teachers.data ?? []

  function choose(sectionId: string, staffId: string) {
    setEdits((e) => {
      const next = { ...e }
      if ((saved.get(sectionId)?.staff_id ?? '') === staffId) delete next[sectionId]
      else next[sectionId] = staffId
      return next
    })
  }

  async function saveAll() {
    setSaving(true)
    const ids = Object.keys(edits)
    const results = await Promise.allSettled(
      ids.map((sectionId) =>
        edits[sectionId]
          ? setTeacher.mutateAsync({ sectionId, staffId: edits[sectionId]!, yearId })
          : removeTeacher.mutateAsync({ sectionId, yearId }),
      ),
    )
    const done = ids.filter((_, i) => results[i]?.status === 'fulfilled')
    setEdits((e) => Object.fromEntries(Object.entries(e).filter(([id]) => !done.includes(id))))
    setSaving(false)
    if (done.length > 0)
      toast.success(t('staff.classTeachers.saved', { sections: localizeDigits(done.length, i18n.language) }))
    const failed = results.find((r) => r.status === 'rejected')
    if (failed?.status === 'rejected') toast.error(errs.message(failed.reason))
  }

  const error = classes.error ?? current.error ?? teachers.error
  if (error)
    return (
      <ErrorState
        description={errs.codes[(error as { code?: string }).code ?? ''] ?? undefined}
        onRetry={() => void Promise.all([classes.refetch(), current.refetch(), teachers.refetch()])}
      />
    )
  if (classes.isPending || current.isPending || teachers.isPending)
    return <Skeleton className="h-72 w-full rounded-lg" aria-busy="true" />
  if (rows.length === 0)
    return (
      <EmptyState
        icon={UsersRound}
        title={t('staff.classTeachers.title')}
        description={t('staff.classTeachers.needSections')}
      />
    )

  const withTeacher = rows.filter((r) => (edits[r.section.id] ?? saved.get(r.section.id)?.staff_id ?? '') !== '')
  return (
    <section className="space-y-4 pb-20">
      <div>
        <h2 className="font-medium">{t('staff.classTeachers.title')}</h2>
        <p className="text-sm text-muted-foreground">
          {t('staff.classTeachers.hint')}{' '}
          {t('staff.assignments.assignedOf', {
            done: localizeDigits(withTeacher.length, i18n.language),
            all: localizeDigits(rows.length, i18n.language),
          })}
        </p>
      </div>
      {teacherList.length === 0 && (
        <p className="flex items-start gap-2 rounded-lg border bg-muted/40 p-3 text-sm">
          <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
          {t('staff.assignments.noTeachers')}
        </p>
      )}
      <div className="rounded-lg border">
        <Table aria-label={t('staff.classTeachers.title')}>
          <TableHeader>
            <TableRow>
              <TableHead>{t('staff.assignments.classSection')}</TableHead>
              <TableHead>{t('staff.classTeachers.teacher')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map(({ klass, section }) => {
              const cur = saved.get(section.id)
              const name = `${klass.name} · ${section.name}`
              return (
                <TableRow key={section.id}>
                  <TableCell className="font-medium whitespace-nowrap">{name}</TableCell>
                  <TableCell>
                    <TeacherSelect
                      className="max-w-xs"
                      label={t('staff.classTeachers.cell', { section: name })}
                      teachers={teacherList}
                      value={edits[section.id] ?? cur?.staff_id ?? ''}
                      saved={cur && { id: cur.staff_id, name: cur.staff_name }}
                      edited={edits[section.id] !== undefined}
                      disabled={!canWrite || saving}
                      onChange={(staffId) => choose(section.id, staffId)}
                    />
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </div>
      <SaveBar
        count={Object.keys(edits).length}
        saving={saving}
        onDiscard={() => setEdits(() => ({}))}
        onSave={() => void saveAll()}
        saveLabel={t('staff.assignments.saveChanges')}
      />
      <LeaveGuard when={shouldBlock} />
    </section>
  )
}
