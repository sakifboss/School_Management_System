import { Link, useLocation } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'

import { BOTTOM_BAR_ITEMS, currentNavItem, type NavItem } from './nav'

/**
 * Mobile-first bottom bar for the guardian / student portal (works from
 * 360px): the first few menu items; the full menu is in the sidebar sheet.
 * Hidden from tablets up, where the sidebar is always there.
 */
export function PortalNav({ items }: { items: NavItem[] }) {
  const { t } = useTranslation()
  const location = useLocation()
  const shown = items.slice(0, BOTTOM_BAR_ITEMS)
  // "/portal" must not stay current on "/portal/children": mark only the best match.
  const current = currentNavItem(shown, location.pathname, location.search as Record<string, unknown>)

  return (
    <nav
      aria-label={t('nav.portal')}
      className="fixed inset-x-0 bottom-0 z-10 border-t bg-background pb-[env(safe-area-inset-bottom)] md:hidden"
    >
      <ul className="mx-auto flex max-w-md">
        {shown.map((item) => (
          <li key={item.labelKey} className="flex-1">
            <Link
              to={item.to}
              className={
                item === current
                  ? 'flex min-h-14 flex-col items-center justify-center gap-1 text-xs font-medium text-primary'
                  : 'flex min-h-14 flex-col items-center justify-center gap-1 text-xs text-muted-foreground'
              }
              aria-current={item === current ? 'page' : undefined}
            >
              <item.icon className="size-5" aria-hidden />
              {t(item.labelKey)}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  )
}
