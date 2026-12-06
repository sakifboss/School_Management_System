import { useQuery } from '@tanstack/react-query'
import { getRouteApi, Link } from '@tanstack/react-router'
import { CalendarDays, ClipboardCheck, Info, Phone } from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { DateText } from '@/components/common/date-text'
import { EmptyState } from '@/components/common/empty-state'
import { ErrorState } from '@/components/common/error-state'
import { PageHeader } from '@/components/common/page-header'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { StudentAvatar } from '@/features/students/components/student-avatar'
import type { RELATIONS } from '@/features/students/schemas'
import { isApiError } from '@/lib/api/errors'
import { localizeDigits } from '@/lib/format/numerals'

import { childQuery, type ChildProfile } from '../api'
import { EnrollmentLine } from './parent-bits'

const route = getRouteApi('/_portal/portal/children/$studentId')

/** /portal/children/$studentId: a child's record, read-only (corrections go through the office). */
export function ChildProfilePage() {
  const { t } = useTranslation()
  const { studentId } = route.useParams()
  const q = useQuery(childQuery(studentId))
  if (q.error) {
    // 404: not one of their children (or no such student). The API never says which.
    if (isApiError(q.error) && q.error.status === 404)
      return <EmptyState title={t('parent.child.notFound')} description={t('parent.child.notFoundHint')} />
    return <ErrorState onRetry={() => void q.refetch()} />
  }
  if (q.isPending) return <Skeleton className="h-72 w-full rounded-lg" aria-busy="true" />
  return <Profile p={q.data} />
}

function Profile({ p }: { p: ChildProfile }) {
  const { t, i18n } = useTranslation()
  const lang = i18n.language
  const dash = '—'
  return (
    <>
      <PageHeader
        title={p.full_name}
        actions={
          <>
            <Button asChild size="sm" variant="outline">
              <Link to="/portal/attendance" search={{ student: p.id }}>
                <ClipboardCheck className="size-4" aria-hidden />
                {t('nav.attendance')}
              </Link>
            </Button>
            <Button asChild size="sm" variant="outline">
              <Link to="/portal/routine" search={{ student: p.id }}>
                <CalendarDays className="size-4" aria-hidden />
                {t('nav.routine')}
              </Link>
            </Button>
          </>
        }
      />
      <Card>
        <CardContent className="flex flex-wrap items-center gap-4">
          <StudentAvatar
            studentId={p.id}
            name={p.full_name}
            hasPhoto={p.has_photo}
            className="size-20"
            fallbackClassName="text-xl"
          />
          <div className="min-w-0 space-y-1">
            {p.full_name_bn && (
              <p className="text-muted-foreground" lang="bn">
                {p.full_name_bn}
              </p>
            )}
            <p className="text-sm">
              {t('parent.studentId')}: <span className="font-mono">{p.student_code}</span>
            </p>
            <EnrollmentLine enrollment={p.enrollment} />
          </div>
        </CardContent>
      </Card>

      <p className="flex items-start gap-2 rounded-lg border bg-muted/40 p-3 text-sm text-muted-foreground">
        <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
        {t('parent.child.correctionHint')}
      </p>

      <section className="space-y-3" aria-label={t('parent.child.details')}>
        <h2 className="font-medium">{t('parent.child.details')}</h2>
        <dl className="grid gap-x-6 gap-y-3 rounded-lg border p-4 text-sm sm:grid-cols-2">
          <Field label={t('students.fields.dob')}>
            {p.date_of_birth ? <DateText value={p.date_of_birth} /> : dash}
          </Field>
          <Field label={t('students.fields.gender')}>{t(`students.gender.${p.gender}`)}</Field>
          <Field label={t('students.fields.bloodGroup')}>{p.blood_group || dash}</Field>
          <Field label={t('students.fields.religion')}>{p.religion || dash}</Field>
          <Field label={t('students.fields.phone')}>{p.phone || dash}</Field>
          <Field label={t('students.fields.email')}>{p.email || dash}</Field>
          <Field label={t('students.fields.presentAddress')}>{p.present_address || dash}</Field>
          <Field label={t('students.fields.permanentAddress')}>{p.permanent_address || dash}</Field>
          <Field label={t('students.fields.admissionDate')}>
            <DateText value={p.admission_date} />
          </Field>
          <Field label={t('students.fields.status')}>{t(`students.studentStatus.${p.status}`)}</Field>
        </dl>
      </section>

      <section className="space-y-3" aria-label={t('parent.child.guardians')}>
        <h2 className="font-medium">{t('parent.child.guardians')}</h2>
        <ul className="grid gap-3 sm:grid-cols-2">
          {p.guardians.map((g) => (
            <li key={`${g.full_name}-${g.phone}`} className="space-y-1 rounded-lg border p-4 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{g.full_name}</span>
                <Badge variant="outline">{t(`students.relation.${g.relation as (typeof RELATIONS)[number]}`)}</Badge>
                {g.is_primary && <Badge variant="secondary">{t('parent.children.primary')}</Badge>}
              </div>
              <p className="flex items-center gap-1 text-muted-foreground">
                <Phone className="size-3.5" aria-hidden />
                {g.phone}
              </p>
            </li>
          ))}
        </ul>
      </section>

      <section className="space-y-3" aria-label={t('parent.child.history')}>
        <h2 className="font-medium">{t('parent.child.history')}</h2>
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-left text-muted-foreground">
              <tr>
                <th className="px-4 py-2 font-medium">{t('students.fields.year')}</th>
                <th className="px-4 py-2 font-medium">{t('students.fields.class')}</th>
                <th className="px-4 py-2 font-medium">{t('students.fields.section')}</th>
                <th className="px-4 py-2 font-medium">{t('students.fields.roll')}</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {p.enrollments.map((e) => (
                <tr key={e.id}>
                  <td className="px-4 py-2">{localizeDigits(e.academic_year_name, lang)}</td>
                  <td className="px-4 py-2">{e.class_name}</td>
                  <td className="px-4 py-2">{e.section_name}</td>
                  <td className="px-4 py-2 tabular-nums">{localizeDigits(e.roll, lang)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  )
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="space-y-0.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd>{children}</dd>
    </div>
  )
}
