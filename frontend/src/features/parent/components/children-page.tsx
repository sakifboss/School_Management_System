import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { CalendarDays, ClipboardCheck, IdCard, UserRound } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { ErrorState } from '@/components/common/error-state'
import { PageHeader } from '@/components/common/page-header'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { StudentAvatar } from '@/features/students/components/student-avatar'
import type { RELATIONS } from '@/features/students/schemas'

import { parentMeQuery } from '../api'
import { EnrollmentLine, NoChildren } from './parent-bits'

/** /portal/children: one card per linked child with shortcuts to their pages. */
export function ChildrenPage() {
  const { t } = useTranslation()
  const q = useQuery(parentMeQuery)
  return (
    <>
      <PageHeader title={t('nav.myChildren')} description={t('parent.children.hint')} />
      {q.error ? (
        <ErrorState onRetry={() => void q.refetch()} />
      ) : q.isPending ? (
        <Skeleton className="h-40 w-full rounded-lg" aria-busy="true" />
      ) : q.data.children.length === 0 ? (
        <NoChildren />
      ) : (
        <ul className="grid gap-4 md:grid-cols-2">
          {q.data.children.map((c) => (
            <li key={c.id}>
              <Card className="h-full">
                <CardContent className="space-y-3">
                  <div className="flex items-center gap-3">
                    <StudentAvatar studentId={c.id} name={c.full_name} hasPhoto={c.has_photo} className="size-14" />
                    <div className="min-w-0 space-y-0.5">
                      <h2 className="font-semibold">{c.full_name}</h2>
                      {c.full_name_bn && (
                        <p className="text-sm text-muted-foreground" lang="bn">
                          {c.full_name_bn}
                        </p>
                      )}
                      <p className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                        <IdCard className="size-3.5" aria-hidden />
                        <span className="font-mono">{c.student_code}</span>
                      </p>
                    </div>
                  </div>
                  <EnrollmentLine enrollment={c.enrollment} />
                  <div className="flex flex-wrap gap-1.5">
                    <Badge variant="outline">
                      {t('parent.children.relation', {
                        relation: t(`students.relation.${c.relation as (typeof RELATIONS)[number]}`),
                      })}
                    </Badge>
                    {c.is_primary && <Badge variant="secondary">{t('parent.children.primary')}</Badge>}
                    {c.status !== 'active' && (
                      <Badge variant="outline">{t(`students.studentStatus.${c.status}`)}</Badge>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button asChild size="sm" variant="outline">
                      <Link to="/portal/children/$studentId" params={{ studentId: c.id }}>
                        <UserRound className="size-4" aria-hidden />
                        {t('parent.viewProfile')}
                      </Link>
                    </Button>
                    <Button asChild size="sm" variant="outline">
                      <Link to="/portal/attendance" search={{ student: c.id }}>
                        <ClipboardCheck className="size-4" aria-hidden />
                        {t('nav.attendance')}
                      </Link>
                    </Button>
                    <Button asChild size="sm" variant="outline">
                      <Link to="/portal/routine" search={{ student: c.id }}>
                        <CalendarDays className="size-4" aria-hidden />
                        {t('nav.routine')}
                      </Link>
                    </Button>
                  </div>
                </CardContent>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}
