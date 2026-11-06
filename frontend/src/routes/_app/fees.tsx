import { createFileRoute, Link, Outlet } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'

import { PageHeader } from '@/components/common/page-header'
import { useMe } from '@/features/auth/api'
import { hasPermission, requirePermission } from '@/lib/auth/permissions'

// Layout for /fees/*: the counter, due list, collection report and setup, one tab each.
export const Route = createFileRoute('/_app/fees')({
  beforeLoad: ({ context }) => requirePermission(context.me, 'fees:read'),
  component: FeesLayout,
})

const tabs = [
  { to: '/fees', key: 'collect' },
  { to: '/fees/dues', key: 'dues' },
  { to: '/fees/collections', key: 'collections' },
  { to: '/fees/setup', key: 'setup', permission: 'fees:write' },
] as const

function FeesLayout() {
  const { t } = useTranslation()
  const { data: me } = useMe()
  return (
    <>
      <PageHeader title={t('fees.title')} description={t('fees.description')} />
      <nav aria-label={t('fees.title')} className="-mt-2 overflow-x-auto border-b">
        <ul className="flex min-w-max gap-1">
          {tabs
            .filter((tab) => !('permission' in tab) || hasPermission(me, tab.permission))
            .map((tab) => (
              <li key={tab.to}>
                <Link
                  to={tab.to}
                  // "/fees" must not stay active on the other tabs.
                  activeOptions={{ exact: true, includeSearch: false }}
                  className="inline-flex h-10 items-center border-b-2 border-transparent px-3 text-sm text-muted-foreground hover:text-foreground"
                  activeProps={{ className: 'border-primary! text-foreground! font-medium', 'aria-current': 'page' }}
                >
                  {t(`fees.tabs.${tab.key}`)}
                </Link>
              </li>
            ))}
        </ul>
      </nav>
      <Outlet />
    </>
  )
}
