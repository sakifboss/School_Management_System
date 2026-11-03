import { describe, expect, it } from 'vitest'

import { guardianSchema, isBDPhone, studentSchema, toStudentInput, emptyStudent } from './schemas'

describe('isBDPhone (same rule as the backend)', () => {
  it.each([
    '01712345678',
    '01312345678',
    '01912345678',
    '+8801712345678',
    '8801712345678',
    '01712-345678',
    ' 01712 345 678 ',
  ])('accepts %s', (p) => expect(isBDPhone(p)).toBe(true))
  it.each(['0171234567', '017123456789', '01212345678', '02712345678', '+88017123456', 'abc', ''])('rejects %s', (p) =>
    expect(isBDPhone(p)).toBe(false),
  )
})

describe('student and guardian schemas', () => {
  it('needs a name and a gender; birth registration is 17 digits or empty', () => {
    const r = studentSchema.safeParse({ ...emptyStudent, birth_registration_no: '123' })
    expect(r.success).toBe(false)
    const paths = r.error!.issues.map((i) => i.path.join('.'))
    expect(paths).toEqual(expect.arrayContaining(['full_name', 'gender', 'birth_registration_no']))
    expect(
      studentSchema.safeParse({
        ...emptyStudent,
        full_name: 'Asif',
        gender: 'male',
        birth_registration_no: '20141234567890123',
      }).success,
    ).toBe(true)
  })

  it('sends empty optional dates and email as null', () => {
    const body = toStudentInput({ ...emptyStudent, full_name: 'Asif', gender: 'male' })
    expect(body).toMatchObject({ date_of_birth: null, email: null, admission_date: null })
  })

  it('checks the guardian phone', () => {
    const g = { full_name: 'Karim', full_name_bn: '', phone: '123', email: '', occupation: '', nid: '', address: '' }
    expect(guardianSchema.safeParse(g).success).toBe(false)
    expect(guardianSchema.safeParse({ ...g, phone: '01711000001' }).success).toBe(true)
  })
})
