import { createFileRoute, Outlet } from '@tanstack/react-router'

import { AppSidebar } from '@/components/layout/app-sidebar'
import { Topbar } from '@/components/layout/topbar'
import { SidebarInset, SidebarProvider } from '@/components/ui/sidebar'

// "_app" is a pathless layout route: it adds the sidebar + topbar around its
// children without adding "/_app" to the URL. WEB 1 adds a beforeLoad here
// that sends signed-out users to /login.
export const Route = createFileRoute('/_app')({
  component: AppLayout,
})

function AppLayout() {
  return (
    <SidebarProvider>
      <AppSidebar />
      <SidebarInset>
        <Topbar />
        <main id="main" className="flex-1 space-y-6 p-4 md:p-6">
          <Outlet />
        </main>
      </SidebarInset>
    </SidebarProvider>
  )
}
