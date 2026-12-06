import { describe, expect, it } from 'vitest'

import { appNav, currentNavItem } from './nav'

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
