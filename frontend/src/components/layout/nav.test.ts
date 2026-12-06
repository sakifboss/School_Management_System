import { describe, expect, it } from 'vitest'

import { appNav, currentNavItem, isTeacherPanel, navFor, teacherNav, portalNavFor } from './nav'

const current = (path: string, search: Record<string, unknown> = {}) => currentNavItem(appNav, path, search)?.labelKey

describe('currentNavItem', () => {
  it('marks the most specific item for the URL', () => {
    expect(current('/')).toBe('nav.dashboard')
    expect(current('/students/123')).toBe('nav.students')
    expect(current('/staff')).toBe('nav.staff')
    expect(current('/staff', { staff_type: 'teacher' })).toBe('nav.teachers')
    expect(current('/staff', { staff_type: 'librarian' })).toBe('nav.staff')
    expect(current('/calendar', { month: '2026-03' })).toBe('nav.calendar')
    expect(current('/activity')).toBe('nav.activity')
  })

  it('matches whole path segments only', () => {
    expect(current('/feesx')).toBeUndefined()
    expect(current('/fees/dues')).toBe('nav.fees')
  })
})

describe('navFor', () => {
  const me = (roles: string[], permissions: string[]) => ({ roles, permissions })
  const labels = (m: ReturnType<typeof me>) => navFor(m).map((i) => i.labelKey)

  it('gives teachers the Teacher panel menu, filtered by permission', () => {
    const teacher = me(['teacher'], ['attendance:read', 'students:read', 'exams:read', 'timetable:read'])
    expect(isTeacherPanel(teacher)).toBe(true)
    expect(labels(teacher)).toEqual([
      'nav.dashboard',
      'nav.myProfile',
      'nav.myClasses',
      'nav.routine',
      'nav.attendance',
      'nav.myStudents',
      'nav.examsResults',
      'nav.settings',
    ])
  })

  it('keeps the full menu for admins (even with the teacher role) and other staff', () => {
    const admin = me(['school_admin', 'teacher'], ['dashboard:admin', 'fees:read', 'staff:read'])
    expect(isTeacherPanel(admin)).toBe(false)
    expect(labels(admin)).toEqual(['nav.dashboard', 'nav.teachers', 'nav.staff', 'nav.fees'])
    expect(labels(me(['accountant'], ['fees:read']))).toEqual(['nav.dashboard', 'nav.fees'])
    expect(navFor(null)).toEqual([expect.objectContaining({ labelKey: 'nav.dashboard' })])
  })

  it('marks the teacher items by path', () => {
    expect(currentNavItem(teacherNav, '/my-classes', {})?.labelKey).toBe('nav.myClasses')
    expect(currentNavItem(teacherNav, '/account/password', {})?.labelKey).toBe('nav.settings')
  })
})

describe('portalNavFor', () => {
  const me = (permissions: string[], roles = ['guardian']) => ({ roles, permissions })

  it('gives a guardian login the Parents panel menu', () => {
    expect(portalNavFor(me(['portal:guardian', 'events:read'])).map((i) => i.to)).toEqual([
      '/portal',
      '/portal/children',
      '/portal/attendance',
      '/portal/routine',
      '/portal/profile',
      '/portal/password',
    ])
  })

  it('keeps the plain portal home for other portal users (students until their panel ships)', () => {
    expect(portalNavFor(me(['portal:student'], ['student'])).map((i) => i.to)).toEqual(['/portal'])
  })
})
