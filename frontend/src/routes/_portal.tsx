import { createFileRoute, Outlet, redirect } from '@tanstack/react-router'

import { AppSidebar } from '@/components/layout/app-sidebar'
import { portalNavFor } from '@/components/layout/nav'
import { PortalNav } from '@/components/layout/portal-nav'
import { Topbar } from '@/components/layout/topbar'
import { SidebarInset, SidebarProvider } from '@/components/ui/sidebar'
import { useMe } from '@/features/auth/api'

// Pathless layout for the guardian / student portal. Mobile-first: on
// phones the menu is a sheet opened from the top bar, with the main pages
// in a bottom bar; from tablets up it is a sidebar, like the dashboard.
export const Route = createFileRoute('/_portal')({
  beforeLoad: ({ context, location }) => {
    if (!context.me) throw redirect({ to: '/login', search: { redirect: location.href } })
    return { me: context.me }
  },
  component: PortalLayout,
})

function PortalLayout() {
  const { data: me } = useMe()
  const items = portalNavFor(me)
  return (
    <SidebarProvider>
      <AppSidebar items={items} />
      <SidebarInset>
        <Topbar />
        {/* pb-24 keeps content clear of the phone's fixed bottom bar. */}
        <div id="main" className="flex-1 space-y-6 p-4 pb-24 md:p-6">
          <Outlet />
        </div>
      </SidebarInset>
      <PortalNav items={items} />
    </SidebarProvider>
  )
}
