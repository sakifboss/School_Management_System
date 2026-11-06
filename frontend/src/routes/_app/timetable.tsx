import { createFileRoute, Link, Outlet } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'

import { PageHeader } from '@/components/common/page-header'
import { useMe } from '@/features/auth/api'
import { hasPermission, requirePermission } from '@/lib/auth/permissions'

// Layout for /timetable/*: the routine grid and (for admins) its setup.
export const Route = createFileRoute('/_app/timetable')({
  beforeLoad: ({ context }) => requirePermission(context.me, 'timetable:read'),
  component: TimetableLayout,
})

function TimetableLayout() {
  const { t } = useTranslation()
  const { data: me } = useMe()
  const tabs: { to: '/timetable' | '/timetable/setup'; key: 'routine' | 'setup' }[] = [
    { to: '/timetable', key: 'routine' },
    ...(hasPermission(me, 'timetable:write') ? [{ to: '/timetable/setup' as const, key: 'setup' as const }] : []),
  ]
  return (
    <>
      <PageHeader title={t('timetable.title')} description={t('timetable.description')} />
      <nav aria-label={t('timetable.title')} className="-mt-2 overflow-x-auto border-b">
        <ul className="flex min-w-max gap-1">
          {tabs.map((tab) => (
            <li key={tab.to}>
              <Link
                to={tab.to}
                activeOptions={{ exact: true, includeSearch: false }}
                className="inline-flex h-10 items-center border-b-2 border-transparent px-3 text-sm text-muted-foreground hover:text-foreground"
                activeProps={{ className: 'border-primary! text-foreground! font-medium', 'aria-current': 'page' }}
              >
                {t(`timetable.tabs.${tab.key}`)}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <Outlet />
    </>
  )
}
