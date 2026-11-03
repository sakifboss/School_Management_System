import { createFileRoute, Outlet } from '@tanstack/react-router'
import { GraduationCap } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { LanguageSwitcher } from '@/components/layout/language-switcher'
import { ThemeToggle } from '@/components/layout/theme-toggle'

// Pathless layout for signed-out pages (login, forgot / reset password).
export const Route = createFileRoute('/_auth')({
  component: AuthLayout,
})

function AuthLayout() {
  const { t } = useTranslation()
  return (
    <div className="flex min-h-svh flex-col bg-muted/40">
      <div className="flex justify-end gap-1 p-3">
        <LanguageSwitcher />
        <ThemeToggle />
      </div>
      <main className="flex flex-1 items-start justify-center px-4 pt-8 sm:items-center sm:pt-0">
        <div className="w-full max-w-sm space-y-6">
          <div className="flex flex-col items-center gap-2 text-center">
            <span className="flex size-12 items-center justify-center rounded-xl bg-primary text-primary-foreground">
              <GraduationCap className="size-6" aria-hidden />
            </span>
            <p className="text-lg font-semibold">{t('app.name')}</p>
          </div>
          <Outlet />
        </div>
      </main>
    </div>
  )
}
