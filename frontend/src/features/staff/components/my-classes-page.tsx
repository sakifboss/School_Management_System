import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { CalendarDays, ClipboardCheck, NotebookPen, School, Users, UserX } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { EmptyState } from '@/components/common/empty-state'
import { ErrorState } from '@/components/common/error-state'
import { PageHeader } from '@/components/common/page-header'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { useMe } from '@/features/auth/api'
import { teacherDashboardQuery } from '@/features/dashboard/api'
import { hasPermission } from '@/lib/auth/permissions'
import { localizeDigits } from '@/lib/format/numerals'

import { groupMyClasses, type MyClass } from '../my-classes'
import { myStaffQuery } from '../my-sections'

/** /my-classes: the sections and subjects the signed-in teacher has this year (Teacher panel "My Classes"). */
export function MyClassesPage() {
  const { t } = useTranslation()
  const q = useQuery(myStaffQuery)
  return (
    <>
      <PageHeader title={t('myClasses.title')} description={t('myClasses.description')} />
      {q.error ? (
        <ErrorState onRetry={() => void q.refetch()} />
      ) : q.isPending ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3" aria-busy="true">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-48 rounded-lg" />
          ))}
        </div>
      ) : q.data === null ? (
        <EmptyState icon={UserX} title={t('profile.notStaffTitle')} description={t('profile.notStaffHint')} />
      ) : (
        <ClassList classes={groupMyClasses(q.data)} />
      )}
    </>
  )
}

function ClassList({ classes }: { classes: MyClass[] }) {
  const { t, i18n } = useTranslation()
  const n = (v: number) => localizeDigits(v, i18n.language)
  const { data: me } = useMe()
  const can = (p: string) => hasPermission(me, p)
  // Head counts and today's register come from the teacher dashboard (same cache as "/").
  const day = useQuery({ ...teacherDashboardQuery, enabled: can('attendance:read') && classes.length > 0 })
  const today = new Map((day.data?.sections ?? []).map((s) => [s.section_id, s]))

  if (classes.length === 0)
    return <EmptyState icon={School} title={t('myClasses.emptyTitle')} description={t('myClasses.emptyHint')} />

  return (
    <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3" aria-label={t('myClasses.title')}>
      {classes.map((c) => {
        const s = today.get(c.sectionId)
        const label = `${c.className} · ${c.sectionName}`
        return (
          <li key={c.sectionId}>
            <Card className="h-full" aria-label={label}>
              <CardHeader>
                <CardTitle className="flex items-start justify-between gap-2 text-base">
                  <span>{label}</span>
                  {c.classTeacher && <Badge variant="secondary">{t('dashboard.teacher.classTeacher')}</Badge>}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                {s && (
                  <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
                    <span>{t('dashboard.teacher.enrolled', { students: n(s.enrolled) })}</span>
                    {s.attendance_marked ? (
                      <span className="text-emerald-700 dark:text-emerald-400">{t('myClasses.marked')}</span>
                    ) : (
                      <span className="text-amber-700 dark:text-amber-300">{t('dashboard.teacher.notMarked')}</span>
                    )}
                  </p>
                )}
                <div className="space-y-1">
                  <p className="text-xs text-muted-foreground">{t('myClasses.subjects')}</p>
                  {c.subjects.length === 0 ? (
                    <p className="text-sm text-muted-foreground">{t('myClasses.noSubjects')}</p>
                  ) : (
                    <ul className="flex flex-wrap gap-1.5">
                      {c.subjects.map((sub) => (
                        <li key={sub.id}>
                          <Badge variant="outline">
                            <span className="font-mono text-muted-foreground">{sub.code}</span> {sub.name}
                          </Badge>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <div className="flex flex-wrap gap-2 pt-1">
                  {can('attendance:read') && (
                    <Button asChild size="sm" variant={s && !s.attendance_marked ? 'default' : 'outline'}>
                      <Link
                        to="/attendance"
                        search={{ section_id: c.sectionId }}
                        aria-label={t('myClasses.attendanceOf', { section: label })}
                      >
                        <ClipboardCheck className="size-4" aria-hidden />
                        {t('nav.attendance')}
                      </Link>
                    </Button>
                  )}
                  {can('students:read') && (
                    <Button asChild size="sm" variant="outline">
                      <Link
                        to="/students"
                        search={{ class_id: c.classId, section_id: c.sectionId }}
                        aria-label={t('myClasses.studentsOf', { section: label })}
                      >
                        <Users className="size-4" aria-hidden />
                        {t('nav.students')}
                      </Link>
                    </Button>
                  )}
                  {can('timetable:read') && (
                    <Button asChild size="sm" variant="outline">
                      <Link
                        to="/timetable"
                        search={{ section_id: c.sectionId }}
                        aria-label={t('myClasses.routineOf', { section: label })}
                      >
                        <CalendarDays className="size-4" aria-hidden />
                        {t('nav.routine')}
                      </Link>
                    </Button>
                  )}
                  {can('marks:write') && c.subjects.length > 0 && (
                    <Button asChild size="sm" variant="outline">
                      <Link
                        to="/exams"
                        search={{ class_id: c.classId }}
                        aria-label={t('myClasses.marksOf', { section: label })}
                      >
                        <NotebookPen className="size-4" aria-hidden />
                        {t('myClasses.marks')}
                      </Link>
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>
          </li>
        )
      })}
    </ul>
  )
}
