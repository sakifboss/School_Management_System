import { createFileRoute, Outlet, redirect } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'

import { LanguageSwitcher } from '@/components/layout/language-switcher'
import { PortalNav } from '@/components/layout/portal-nav'
import { ThemeToggle } from '@/components/layout/theme-toggle'

// Pathless layout for the guardian / student portal: mobile-first, with a
// bottom navigation bar instead of a sidebar.
export const Route = createFileRoute('/_portal')({
  beforeLoad: ({ context, location }) => {
    if (!context.me) throw redirect({ to: '/login', search: { redirect: location.href } })
    return { me: context.me }
  },
  component: PortalLayout,
})

function PortalLayout() {
  const { t } = useTranslation()
  return (
    <div className="min-h-svh bg-muted/40">
      <header className="sticky top-0 z-10 flex h-14 items-center gap-2 border-b bg-background px-4">
        <span className="truncate font-semibold">{t('app.shortName')}</span>
        <div className="ml-auto flex items-center gap-1">
          <LanguageSwitcher />
          <ThemeToggle />
        </div>
      </header>
      {/* pb-20 keeps content clear of the fixed bottom bar. */}
      <main id="main" className="mx-auto max-w-md space-y-4 p-4 pb-20">
        <Outlet />
      </main>
      <PortalNav />
    </div>
  )
}
