import type { LinkProps } from '@tanstack/react-router'
import {
  BriefcaseBusiness,
  CalendarDays,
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
  /** Shown only to users with this permission (or any of these). */
  permission?: string | readonly string[]
}

/** Dashboard sidebar. Each later phase adds its pages here. */
export const appNav: NavItem[] = [
  { to: '/', labelKey: 'nav.dashboard', icon: LayoutDashboard },
  { to: '/students', labelKey: 'nav.students', icon: Users, permission: 'students:read' },
  { to: '/attendance', labelKey: 'nav.attendance', icon: ClipboardCheck, permission: 'attendance:read' },
  { to: '/exams', labelKey: 'nav.exams', icon: NotebookPen, permission: 'exams:read' },
  { to: '/timetable', labelKey: 'nav.timetable', icon: CalendarDays, permission: 'timetable:read' },
  { to: '/fees', labelKey: 'nav.fees', icon: Wallet, permission: 'fees:read' },
  { to: '/notices', labelKey: 'nav.notices', icon: Megaphone, permission: 'notices:read' },
  { to: '/staff', labelKey: 'nav.staff', icon: BriefcaseBusiness, permission: 'staff:read' },
  { to: '/academics', labelKey: 'nav.academics', icon: GraduationCap, permission: 'academics:read' },
]

/** Guardian / student portal bottom bar (WEB 10 fills it in). */
export const portalNav: NavItem[] = [{ to: '/portal', labelKey: 'nav.portalHome', icon: House }]
