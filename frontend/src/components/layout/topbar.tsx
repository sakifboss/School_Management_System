import { useTranslation } from 'react-i18next'

import { Separator } from '@/components/ui/separator'
import { SidebarTrigger } from '@/components/ui/sidebar'
import { UserMenu } from '@/features/auth/components/user-menu'
import { EmergencyButton } from '@/features/emergency/components/emergency-button'

import { LanguageSwitcher } from './language-switcher'
import { ThemeToggle } from './theme-toggle'

export function Topbar() {
  const { t } = useTranslation()

  return (
    <header className="sticky top-0 z-10 flex h-14 shrink-0 items-center gap-2 border-b bg-background/95 px-4 backdrop-blur">
      <SidebarTrigger aria-label={t('nav.toggleSidebar')} />
      <Separator orientation="vertical" className="h-4" />
      <span className="min-w-0 truncate text-sm font-medium">{t('app.name')}</span>
      <div className="ml-auto flex items-center gap-1">
        <EmergencyButton />
        <LanguageSwitcher />
        <ThemeToggle />
        <UserMenu />
      </div>
    </header>
  )
}
