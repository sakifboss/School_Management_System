import { describe, expect, it } from 'vitest'

import { initials } from './initials'

describe('initials', () => {
  it('first and last name', () => {
    expect(initials('Karim Hossain')).toBe('KH')
    expect(initials('  md abdul  karim ')).toBe('MK')
    expect(initials('Rahim')).toBe('R')
    expect(initials('')).toBe('?')
  })
})
