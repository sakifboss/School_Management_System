import type { LinkProps } from '@tanstack/react-router'
import {
  BriefcaseBusiness,
  CalendarDays,
  CalendarRange,
  History,
  Presentation,
  ClipboardCheck,
  Wallet,
  GraduationCap,
  House,
  LayoutDashboard,
  Megaphone,
  NotebookPen,
  Users,
  type LucideIcon,
} from 'lucide-react'

import type en from '@/locales/en.json'

export type NavItem = {
  to: NonNullable<LinkProps['to']> // a real route: typos fail type-checking
  labelKey: `nav.${keyof (typeof en)['nav']}`
  icon: LucideIcon
  /** Search params of the link; the item is current only when the URL has them too. */
  search?: Record<string, string>
  /** Shown only to users with this permission (or any of these). */
  permission?: string | readonly string[]
}

/** Dashboard sidebar. Each later phase adds its pages here. */
export const appNav: NavItem[] = [
  { to: '/', labelKey: 'nav.dashboard', icon: LayoutDashboard },
  { to: '/students', labelKey: 'nav.students', icon: Users, permission: 'students:read' },
  {
    to: '/staff',
    search: { staff_type: 'teacher' },
    labelKey: 'nav.teachers',
    icon: Presentation,
    permission: 'staff:read',
  },
  { to: '/staff', labelKey: 'nav.staff', icon: BriefcaseBusiness, permission: 'staff:read' },
  { to: '/attendance', labelKey: 'nav.attendance', icon: ClipboardCheck, permission: 'attendance:read' },
  { to: '/exams', labelKey: 'nav.exams', icon: NotebookPen, permission: 'exams:read' },
  { to: '/timetable', labelKey: 'nav.timetable', icon: CalendarDays, permission: 'timetable:read' },
  { to: '/fees', labelKey: 'nav.fees', icon: Wallet, permission: 'fees:read' },
  { to: '/calendar', labelKey: 'nav.calendar', icon: CalendarRange, permission: 'events:read' },
  { to: '/notices', labelKey: 'nav.notices', icon: Megaphone, permission: 'notices:read' },
  { to: '/academics', labelKey: 'nav.academics', icon: GraduationCap, permission: 'academics:read' },
  { to: '/activity', labelKey: 'nav.activity', icon: History, permission: 'audit:read' },
]

/**
 * The item for the current page: the one whose path matches (the path or
 * below it; "/" only exactly) and whose search params are all in the URL,
 * preferring the most specific (more search params, then the longer path).
 * So /staff?staff_type=teacher marks "Teachers", /staff marks "Staff".
 */
export function currentNavItem(
  items: readonly NavItem[],
  pathname: string,
  search: Record<string, unknown>,
): NavItem | undefined {
  const matches = items.filter((item) => {
    const to = item.to as string
    const pathOk = to === '/' ? pathname === '/' : pathname === to || pathname.startsWith(`${to}/`)
    return pathOk && Object.entries(item.search ?? {}).every(([k, v]) => String(search[k] ?? '') === v)
  })
  const weight = (i: NavItem) => Object.keys(i.search ?? {}).length * 1000 + (i.to as string).length
  return matches.sort((a, b) => weight(b) - weight(a))[0]
}

/** Guardian / student portal bottom bar (WEB 10 fills it in). */
export const portalNav: NavItem[] = [{ to: '/portal', labelKey: 'nav.portalHome', icon: House }]
