import { createFileRoute, Link, Outlet } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'

import { PageHeader } from '@/components/common/page-header'
import { requirePermission } from '@/lib/auth/permissions'

// Layout for /academics/*: the page title and a tab per section. Tabs are
// links (each tab has its own URL), so back/forward and reload just work.
export const Route = createFileRoute('/_app/academics')({
  beforeLoad: ({ context }) => requirePermission(context.me, 'academics:read'),
  component: AcademicsLayout,
})

const tabs = [
  { to: '/academics/years', key: 'years' },
  { to: '/academics/classes', key: 'classes' },
  { to: '/academics/subjects', key: 'subjects' },
  { to: '/academics/class-subjects', key: 'classSubjects' },
] as const

function AcademicsLayout() {
  const { t } = useTranslation()
  return (
    <>
      <PageHeader title={t('academics.title')} description={t('academics.description')} />
      <nav aria-label={t('academics.title')} className="-mt-2 overflow-x-auto border-b">
        <ul className="flex min-w-max gap-1">
          {tabs.map((tab) => (
            <li key={tab.to}>
              <Link
                to={tab.to}
                className="inline-flex h-10 items-center border-b-2 border-transparent px-3 text-sm text-muted-foreground hover:text-foreground"
                activeProps={{ className: 'border-primary! text-foreground! font-medium', 'aria-current': 'page' }}
              >
                {t(`academics.tabs.${tab.key}`)}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <Outlet />
    </>
  )
}
