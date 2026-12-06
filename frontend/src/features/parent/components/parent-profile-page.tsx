import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { Info, KeyRound } from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { ErrorState } from '@/components/common/error-state'
import { PageHeader } from '@/components/common/page-header'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { StudentAvatar } from '@/features/students/components/student-avatar'
import { initials } from '@/lib/format/initials'

import { parentMeQuery } from '../api'
import { EnrollmentLine } from './parent-bits'

/** /portal/profile: the guardian's own details (read-only) and their children. */
export function ParentProfilePage() {
  const { t } = useTranslation()
  const q = useQuery(parentMeQuery)
  if (q.error) return <ErrorState onRetry={() => void q.refetch()} />
  if (q.isPending) return <Skeleton className="h-72 w-full rounded-lg" aria-busy="true" />
  const g = q.data
  const dash = '—'
  return (
    <>
      <PageHeader
        title={t('nav.myProfile')}
        actions={
          <Button asChild size="sm" variant="outline">
            <Link to="/portal/password">
              <KeyRound className="size-4" aria-hidden />
              {t('auth.changeTitle')}
            </Link>
          </Button>
        }
      />
      <Card>
        <CardContent className="flex flex-wrap items-center gap-4">
          <Avatar className="size-16">
            <AvatarFallback className="text-lg font-medium">{initials(g.full_name)}</AvatarFallback>
          </Avatar>
          <div className="min-w-0 space-y-0.5">
            <h2 className="text-lg font-semibold">{g.full_name}</h2>
            {g.full_name_bn && (
              <p className="text-muted-foreground" lang="bn">
                {g.full_name_bn}
              </p>
            )}
          </div>
        </CardContent>
      </Card>
      <dl className="grid gap-x-6 gap-y-3 rounded-lg border p-4 text-sm sm:grid-cols-2">
        <Field label={t('students.fields.phone')}>{g.phone}</Field>
        <Field label={t('students.fields.email')}>{g.email || dash}</Field>
        <Field label={t('students.fields.occupation')}>{g.occupation || dash}</Field>
        <Field label={t('students.fields.address')}>{g.address || dash}</Field>
      </dl>
      <p className="flex items-start gap-2 rounded-lg border bg-muted/40 p-3 text-sm text-muted-foreground">
        <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
        {t('parent.profile.correctionHint')}
      </p>
      <section className="space-y-3" aria-label={t('nav.myChildren')}>
        <h2 className="font-medium">{t('nav.myChildren')}</h2>
        <ul className="divide-y rounded-lg border">
          {g.children.map((c) => (
            <li key={c.id}>
              <Link
                to="/portal/children/$studentId"
                params={{ studentId: c.id }}
                className="flex items-center gap-3 px-4 py-3 hover:bg-muted/50"
              >
                <StudentAvatar studentId={c.id} name={c.full_name} hasPhoto={c.has_photo} className="size-10" />
                <span className="min-w-0">
                  <span className="block font-medium">{c.full_name}</span>
                  <EnrollmentLine enrollment={c.enrollment} className="text-xs" />
                </span>
              </Link>
            </li>
          ))}
        </ul>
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
