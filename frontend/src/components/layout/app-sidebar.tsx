import { Link, useLocation } from '@tanstack/react-router'
import { GraduationCap } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  useSidebar,
} from '@/components/ui/sidebar'
import { useMe } from '@/features/auth/api'

import { currentNavItem, navFor, type NavItem } from './nav'

/** The sidebar; `items` replaces the dashboard menu (the portal passes its own). */
export function AppSidebar({ items: given }: { items?: NavItem[] } = {}) {
  const { t } = useTranslation()
  const { data: me } = useMe()
  // Only links the user may open (UX; the API still checks every request).
  // Teachers get their own, shorter menu (the Teacher panel).
  const items = given ?? navFor(me)
  // Two items may share a path (Teachers = Staff filtered): mark only the most specific one.
  const location = useLocation()
  const current = currentNavItem(items, location.pathname, location.search as Record<string, unknown>)
  // On phones the sidebar is a sheet over the page: close it once a link is chosen.
  const { isMobile, setOpenMobile } = useSidebar()
  const close = () => {
    if (isMobile) setOpenMobile(false)
  }

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg" asChild>
              <Link to="/" onClick={close}>
                <span className="flex size-8 items-center justify-center rounded-md bg-primary text-primary-foreground">
                  <GraduationCap className="size-4" />
                </span>
                <span className="truncate font-semibold">{t('app.shortName')}</span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupContent>
            <nav aria-label={t('nav.main')}>
              <SidebarMenu>
                {items.map((item) => (
                  <SidebarMenuItem key={item.labelKey}>
                    <SidebarMenuButton asChild tooltip={t(item.labelKey)} isActive={item === current}>
                      {/* data-active / aria-current mark the current page for styling and screen readers. */}
                      <Link
                        to={item.to}
                        {...(item.search ? { search: item.search as never } : {})}
                        aria-current={item === current ? 'page' : undefined}
                        onClick={close}
                      >
                        <item.icon />
                        <span>{t(item.labelKey)}</span>
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </nav>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter>
        <p className="px-2 text-xs text-muted-foreground group-data-[collapsible=icon]:hidden">
          {t('app.version', { version: __APP_VERSION__ })}
        </p>
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  )
}
