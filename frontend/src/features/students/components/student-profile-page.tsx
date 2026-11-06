import { useSuspenseQuery } from '@tanstack/react-query'
import { getRouteApi, Link, useNavigate } from '@tanstack/react-router'
import { ArrowLeft, Pencil, Trash2 } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { Can } from '@/components/common/can'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { DateText } from '@/components/common/date-text'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { StudentAttendanceTab } from '@/features/attendance/components/student-attendance-tab'
import { StudentResultsTab } from '@/features/exams/components/student-results-tab'
import { StudentFeesTab } from '@/features/fees/components/student-fees-tab'
import { useMe } from '@/features/auth/api'
import { hasPermission } from '@/lib/auth/permissions'
import { localizeDigits } from '@/lib/format/numerals'

import { studentQuery, useDeleteStudent, type StudentProfile } from '../api'
import { useStudentsError } from '../errors'
import { PROFILE_TABS, TAB_PERMISSION } from '../profile-tabs'
import { DocumentsTab } from './documents-tab'
import { EnrollmentsTab } from './enrollments-tab'
import { GuardiansTab } from './guardians-tab'
import { StudentEditDialog } from './student-edit-dialog'

const route = getRouteApi('/_app/students/$studentId')

export function StudentProfilePage() {
  const { t, i18n } = useTranslation()
  const { studentId } = route.useParams()
  const { tab: wanted } = route.useSearch()
  const { data: me } = useMe()
  const tabs = PROFILE_TABS.filter((k) => !TAB_PERMISSION[k] || hasPermission(me, TAB_PERMISSION[k]!))
  // A tab the user can't open (e.g. ?tab=attendance for an accountant) shows the overview.
  const tab = tabs.includes(wanted) ? wanted : 'overview'
  // The loader already fetched it, so this never suspends on first render.
  const { data: s } = useSuspenseQuery(studentQuery(studentId))
  const current = s.enrollments.find((e) => e.status === 'active') ?? s.enrollments[0]
  const n = (v: number) => localizeDigits(v, i18n.language)

  return (
    <div className="space-y-6">
      <Link
        to="/students"
        className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" aria-hidden />
        {t('students.profile.backToList')}
      </Link>

      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">{s.full_name}</h1>
          {s.full_name_bn && (
            <p className="text-muted-foreground" lang="bn">
              {s.full_name_bn}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <span className="font-mono">{s.student_code}</span>
            {current && (
              <span>
                {current.class_name} · {current.section_name} ·{' '}
                {t('students.list.rollShort', { roll: n(current.roll) })}
              </span>
            )}
            <Badge variant={s.status === 'active' ? 'secondary' : 'outline'}>
              {t(`students.studentStatus.${s.status}`)}
            </Badge>
          </div>
        </div>
        <ProfileActions student={s} />
      </header>

      <nav aria-label={s.full_name} className="overflow-x-auto border-b">
        <ul className="flex min-w-max gap-1">
          {tabs.map((key) => (
            <li key={key}>
              <Link
                to="."
                search={{ tab: key }}
                className="inline-flex h-10 items-center border-b-2 border-transparent px-3 text-sm text-muted-foreground hover:text-foreground"
                activeOptions={{ includeSearch: true }}
                activeProps={{ className: 'border-primary! text-foreground! font-medium', 'aria-current': 'page' }}
              >
                {t(`students.profile.tabs.${key}`)}
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      {tab === 'overview' && <Overview student={s} />}
      {tab === 'guardians' && <GuardiansTab student={s} />}
      {tab === 'enrollments' && <EnrollmentsTab student={s} />}
      {tab === 'documents' && <DocumentsTab student={s} />}
      {tab === 'attendance' && <StudentAttendanceTab student={s} />}
      {tab === 'results' && <StudentResultsTab student={s} />}
      {tab === 'fees' && <StudentFeesTab student={s} />}
    </div>
  )
}

function ProfileActions({ student }: { student: StudentProfile }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const remove = useDeleteStudent()
  const errs = useStudentsError()
  const [editing, setEditing] = useState(false)
  const [deleting, setDeleting] = useState(false)
  return (
    <Can permission="students:write">
      <div className="flex gap-2">
        <Button variant="outline" onClick={() => setEditing(true)}>
          <Pencil className="size-4" aria-hidden />
          {t('students.profile.edit')}
        </Button>
        <Button variant="outline" className="text-destructive" onClick={() => setDeleting(true)}>
          <Trash2 className="size-4" aria-hidden />
          {t('students.profile.delete')}
        </Button>
      </div>
      <StudentEditDialog open={editing} onOpenChange={setEditing} student={student} />
      <ConfirmDialog
        open={deleting}
        onOpenChange={setDeleting}
        title={t('students.profile.deleteTitle', { name: student.full_name })}
        description={t('students.profile.deleteHint')}
        confirmLabel={t('common.delete')}
        destructive
        onConfirm={async () => {
          try {
            await remove.mutateAsync(student.id)
            toast.success(t('common.deleted'))
            await navigate({ to: '/students' })
          } catch (err) {
            toast.error(errs.message(err))
            throw err
          }
        }}
      />
    </Can>
  )
}

function Overview({ student: s }: { student: StudentProfile }) {
  const { t } = useTranslation()
  const f = (k: string) => t(`students.fields.${k}` as never)
  const none = <span className="text-muted-foreground">{t('common.none')}</span>
  const rows: [string, ReactNode][] = [
    [f('gender'), t(`students.gender.${s.gender}`)],
    [f('dob'), s.date_of_birth ? <DateText value={s.date_of_birth} /> : none],
    [f('bloodGroup'), s.blood_group || none],
    [f('religion'), s.religion || none],
    [f('birthReg'), s.birth_registration_no ? <span className="font-mono">{s.birth_registration_no}</span> : none],
    [f('phone'), s.phone || none],
    [f('email'), s.email || none],
    [f('presentAddress'), s.present_address || none],
    [f('permanentAddress'), s.permanent_address || none],
    [f('admissionDate'), <DateText key="a" value={s.admission_date} />],
  ]
  return (
    <Card>
      <CardContent>
        <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
          {rows.map(([label, value]) => (
            <div key={label} className="space-y-0.5">
              <dt className="text-xs text-muted-foreground">{label}</dt>
              <dd className="text-sm">{value}</dd>
            </div>
          ))}
        </dl>
      </CardContent>
    </Card>
  )
}
