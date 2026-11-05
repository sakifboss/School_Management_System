import { createFileRoute, Link, Outlet } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'

import { PageHeader } from '@/components/common/page-header'
import { requirePermission } from '@/lib/auth/permissions'

// Layout for /attendance/*: the register and the two reports, one tab each.
export const Route = createFileRoute('/_app/attendance')({
  beforeLoad: ({ context }) => requirePermission(context.me, 'attendance:read'),
  component: AttendanceLayout,
})

const tabs = [
  { to: '/attendance', key: 'register' },
  { to: '/attendance/daily', key: 'daily' },
  { to: '/attendance/monthly', key: 'monthly' },
] as const

function AttendanceLayout() {
  const { t } = useTranslation()
  return (
    <>
      <PageHeader title={t('attendance.title')} description={t('attendance.description')} />
      <nav aria-label={t('attendance.title')} className="-mt-2 overflow-x-auto border-b">
        <ul className="flex min-w-max gap-1">
          {tabs.map((tab) => (
            <li key={tab.to}>
              <Link
                to={tab.to}
                // "/attendance" must not stay active on the report tabs.
                activeOptions={{ exact: true }}
                className="inline-flex h-10 items-center border-b-2 border-transparent px-3 text-sm text-muted-foreground hover:text-foreground"
                activeProps={{ className: 'border-primary! text-foreground! font-medium', 'aria-current': 'page' }}
              >
                {t(`attendance.tabs.${tab.key}`)}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <Outlet />
    </>
  )
}
