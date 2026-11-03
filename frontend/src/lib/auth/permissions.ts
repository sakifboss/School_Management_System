import { redirect } from '@tanstack/react-router'

type WithPermissions = { roles: string[]; permissions: string[] } | null | undefined

/**
 * Permission checks for the UI. They are UX only (hide a button, skip a
 * menu item); the API enforces the real rules (CLAUDE.md rule 4).
 * `permission` may be a list: any one of them is enough.
 */
export function hasPermission(me: WithPermissions, permission: string | readonly string[]): boolean {
  if (!me) return false
  const wanted = typeof permission === 'string' ? [permission] : permission
  return wanted.some((p) => me.permissions.includes(p))
}

const PORTAL_ROLES = ['guardian', 'student']

/** Guardians and students use the portal, not the staff dashboard. */
export function isPortalOnly(me: WithPermissions): boolean {
  return !!me && me.roles.length > 0 && me.roles.every((r) => PORTAL_ROLES.includes(r))
}

/**
 * For a route's beforeLoad: sends users without the permission to the 403
 * page. Example:
 *
 *   beforeLoad: ({ context }) => requirePermission(context.me, 'students:read')
 */
export function requirePermission(me: WithPermissions, permission: string | readonly string[]) {
  if (!hasPermission(me, permission)) throw redirect({ to: '/forbidden' })
}

/**
 * Only allow redirects to our own pages after login: "/students?page=2" is
 * fine, "https://evil.example" or "//evil.example" are not (open redirect).
 */
export function safeRedirect(target: string | undefined): string {
  if (!target || !target.startsWith('/') || target.startsWith('//') || target.startsWith('/\\')) return '/'
  return target
}
