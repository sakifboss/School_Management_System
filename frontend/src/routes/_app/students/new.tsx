import { createFileRoute } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'

import { PageHeader } from '@/components/common/page-header'
import { classesQuery, yearsQuery } from '@/features/academics/api'
import { AdmissionForm } from '@/features/students/components/admission-form'
import { requirePermission } from '@/lib/auth/permissions'

export const Route = createFileRoute('/_app/students/new')({
  beforeLoad: ({ context }) => requirePermission(context.me, 'students:write'),
  loader: ({ context: { queryClient } }) =>
    Promise.all([queryClient.prefetchQuery(classesQuery), queryClient.prefetchQuery(yearsQuery)]),
  component: AdmitPage,
})

function AdmitPage() {
  const { t } = useTranslation()
  return (
    <>
      <PageHeader title={t('students.admission.title')} description={t('students.admission.hint')} />
      <AdmissionForm />
    </>
  )
}
