import type { LinkProps } from '@tanstack/react-router'
import { House, LayoutDashboard, type LucideIcon } from 'lucide-react'

import type en from '@/locales/en.json'

export type NavItem = {
  to: NonNullable<LinkProps['to']> // a real route: typos fail type-checking
  labelKey: `nav.${keyof (typeof en)['nav']}`
  icon: LucideIcon
  /** Shown only to users with this permission (wired up with /me in WEB 1). */
  permission?: string
}

/** Dashboard sidebar. Each later phase adds its pages here. */
export const appNav: NavItem[] = [{ to: '/', labelKey: 'nav.dashboard', icon: LayoutDashboard }]

/** Guardian / student portal bottom bar (WEB 10 fills it in). */
export const portalNav: NavItem[] = [{ to: '/portal', labelKey: 'nav.portalHome', icon: House }]
