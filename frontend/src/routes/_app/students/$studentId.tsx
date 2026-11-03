import { createFileRoute, Link, notFound } from '@tanstack/react-router'
import { UserX } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { z } from 'zod'

import { EmptyState } from '@/components/common/empty-state'
import { Button } from '@/components/ui/button'
import { studentQuery } from '@/features/students/api'
import { StudentProfilePage } from '@/features/students/components/student-profile-page'
import { PROFILE_TABS } from '@/features/students/profile-tabs'
import { isApiError } from '@/lib/api/errors'

export const Route = createFileRoute('/_app/students/$studentId')({
  // ?tab=overview|… keeps the open tab in the URL.
  validateSearch: z.object({ tab: z.enum(PROFILE_TABS).catch('overview').default('overview') }),
  loader: async ({ context, params }) => {
    try {
      await context.queryClient.ensureQueryData(studentQuery(params.studentId))
    } catch (err) {
      // 404: no such student, or (for a teacher) not in their sections.
      if (isApiError(err) && err.status === 404) throw notFound()
      throw err
    }
  },
  notFoundComponent: StudentNotFound,
  component: StudentProfilePage,
})

function StudentNotFound() {
  const { t } = useTranslation()
  return (
    <EmptyState
      icon={UserX}
      title={t('students.profile.notFound')}
      description={t('students.profile.notFoundHint')}
      action={
        <Button asChild variant="outline">
          <Link to="/students">{t('students.profile.backToList')}</Link>
        </Button>
      }
    />
  )
}
