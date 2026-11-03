import { Link } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'

import { portalNav } from './nav'

/** Mobile-first bottom bar for the guardian / student portal (works from 360px). */
export function PortalNav() {
  const { t } = useTranslation()

  return (
    <nav
      aria-label={t('nav.portal')}
      className="fixed inset-x-0 bottom-0 z-10 border-t bg-background pb-[env(safe-area-inset-bottom)]"
    >
      <ul className="mx-auto flex max-w-md">
        {portalNav.map((item) => (
          <li key={item.to} className="flex-1">
            <Link
              to={item.to}
              className="flex min-h-14 flex-col items-center justify-center gap-1 text-xs text-muted-foreground"
              activeProps={{ className: 'text-primary font-medium', 'aria-current': 'page' }}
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
