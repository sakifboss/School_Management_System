import type { LinkProps } from '@tanstack/react-router'
import {
  BriefcaseBusiness,
  CalendarDays,
  CalendarRange,
  History,
  Presentation,
  ClipboardCheck,
  School,
  Settings,
  Siren,
  UserRound,
  Wallet,
  GraduationCap,
  House,
  LayoutDashboard,
  Megaphone,
  NotebookPen,
  Users,
  type LucideIcon,
} from 'lucide-react'

import { hasPermission } from '@/lib/auth/permissions'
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
  { to: '/emergency-contacts', labelKey: 'nav.emergency', icon: Siren, permission: 'emergency:write' },
  { to: '/activity', labelKey: 'nav.activity', icon: History, permission: 'audit:read' },
]

/**
 * Teacher panel sidebar (Teacher_Panel_Feature_List): the teacher's own
 * work only. Fees, staff management and academic settings are not in it
 * (and the API refuses them: teachers lack those permissions).
 */
export const teacherNav: NavItem[] = [
  { to: '/', labelKey: 'nav.dashboard', icon: LayoutDashboard },
  { to: '/profile', labelKey: 'nav.myProfile', icon: UserRound },
  { to: '/my-classes', labelKey: 'nav.myClasses', icon: School },
  { to: '/timetable', labelKey: 'nav.routine', icon: CalendarDays, permission: 'timetable:read' },
  { to: '/attendance', labelKey: 'nav.attendance', icon: ClipboardCheck, permission: 'attendance:read' },
  { to: '/students', labelKey: 'nav.myStudents', icon: Users, permission: 'students:read' },
  { to: '/exams', labelKey: 'nav.examsResults', icon: NotebookPen, permission: 'exams:read' },
  { to: '/notices', labelKey: 'nav.notices', icon: Megaphone, permission: 'notices:read' },
  { to: '/calendar', labelKey: 'nav.calendar', icon: CalendarRange, permission: 'events:read' },
  { to: '/account/password', labelKey: 'nav.settings', icon: Settings },
]

type Me = Parameters<typeof hasPermission>[0]

/** Teachers (without the admin dashboard) get the Teacher panel menu; everyone else the full one. */
export function isTeacherPanel(me: Me): boolean {
  return !!me && me.roles.includes('teacher') && !hasPermission(me, 'dashboard:admin')
}

/** The sidebar items this user may open (UX only; the API checks every request). */
export function navFor(me: Me): NavItem[] {
  const items = isTeacherPanel(me) ? teacherNav : appNav
  return items.filter((item) => !item.permission || hasPermission(me, item.permission))
}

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

/** Guardian / student portal menu before their panel exists (students until Student S1 web). */
export const portalNav: NavItem[] = [{ to: '/portal', labelKey: 'nav.portalHome', icon: House }]

/**
 * Parents panel menu (Parents_Panel_Feature_List, Phase 1): only pages that
 * exist. Results, exam schedule, fees, assignments, notices and messages
 * join it in later phases, when their APIs exist.
 */
export const parentNav: NavItem[] = [
  { to: '/portal', labelKey: 'nav.dashboard', icon: LayoutDashboard },
  { to: '/portal/children', labelKey: 'nav.myChildren', icon: Users },
  { to: '/portal/attendance', labelKey: 'nav.attendance', icon: ClipboardCheck },
  { to: '/portal/routine', labelKey: 'nav.routine', icon: CalendarDays },
  { to: '/portal/profile', labelKey: 'nav.myProfile', icon: UserRound },
  { to: '/portal/password', labelKey: 'nav.settings', icon: Settings },
]

/** A guardian login (portal:guardian) gets the Parents panel. */
export function isParentPanel(me: Me): boolean {
  return hasPermission(me, 'portal:guardian')
}

/** The portal's menu for this user. */
export function portalNavFor(me: Me): NavItem[] {
  return isParentPanel(me) ? parentNav : portalNav
}

/** How many portal items fit the phone's bottom bar; the rest are in the menu. */
export const BOTTOM_BAR_ITEMS = 4
