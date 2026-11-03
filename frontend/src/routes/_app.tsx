import { createFileRoute, Outlet, redirect } from '@tanstack/react-router'

import { AppSidebar } from '@/components/layout/app-sidebar'
import { Topbar } from '@/components/layout/topbar'
import { SidebarInset, SidebarProvider } from '@/components/ui/sidebar'
import { isPortalOnly } from '@/lib/auth/permissions'

// "_app" is a pathless layout route: it adds the sidebar + topbar around its
// children without adding "/_app" to the URL.
export const Route = createFileRoute('/_app')({
  // Signed-out users go to /login and come back here afterwards; guardians
  // and students go to their portal.
  beforeLoad: ({ context, location }) => {
    if (!context.me) throw redirect({ to: '/login', search: { redirect: location.href } })
    if (isPortalOnly(context.me)) throw redirect({ to: '/portal' })
    return { me: context.me } // narrowed: children see a non-null me
  },
  component: AppLayout,
})

function AppLayout() {
  return (
    <SidebarProvider>
      <AppSidebar />
      <SidebarInset>
        <Topbar />
        {/* SidebarInset is already the page's <main> landmark (one per page). */}
        <div id="main" className="flex-1 space-y-6 p-4 md:p-6">
          <Outlet />
        </div>
      </SidebarInset>
    </SidebarProvider>
  )
}
