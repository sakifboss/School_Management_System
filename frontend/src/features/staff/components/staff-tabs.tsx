import { Link } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'

const tabs = [
  { to: '/staff', key: 'list' },
  { to: '/staff/assignments', key: 'assignments' },
  { to: '/staff/class-teachers', key: 'classTeachers' },
] as const

/** Links between the three staff pages (each has its own URL). */
export function StaffTabs() {
  const { t } = useTranslation()
  return (
    <nav aria-label={t('staff.title')} className="-mt-2 overflow-x-auto border-b">
      <ul className="flex min-w-max gap-1">
        {tabs.map((tab) => (
          <li key={tab.to}>
            <Link
              to={tab.to}
              // "/staff" must not stay active on "/staff/assignments".
              activeOptions={{ exact: true }}
              className="inline-flex h-10 items-center border-b-2 border-transparent px-3 text-sm text-muted-foreground hover:text-foreground"
              activeProps={{ className: 'border-primary! text-foreground! font-medium', 'aria-current': 'page' }}
            >
              {t(`staff.tabs.${tab.key}`)}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  )
}
