import { z } from 'zod'

import type { GuardianInput, StudentInput } from './api'

// Messages are i18n keys (TextField / SelectField translate them).
// Limits follow openapi.yaml (StudentInput, GuardianInput, AdmissionRequest).

export const GENDERS = ['male', 'female', 'other'] as const
export const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'] as const
export const STUDENT_STATUSES = ['active', 'transferred', 'graduated', 'dropped'] as const
/** A Parents panel login for a guardian (POST /guardians/{id}/account). */
export const accountSchema = z.object({
  email: z.string().trim().min(1, 'validation.required').email('validation.email').max(254),
  password: z.string().min(8, 'validation.passwordMin').max(72, 'validation.passwordMax'),
})
export type AccountValues = z.infer<typeof accountSchema>

export const RELATIONS = [
  'father',
  'mother',
  'guardian',
  'brother',
  'sister',
  'uncle',
  'aunt',
  'grandparent',
  'other',
] as const

const optionalDate = z.union([z.literal(''), z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'validation.date')])
const optionalEmail = z.union([z.literal(''), z.string().trim().email('validation.email').max(254)])
/**
 * Same rule as the backend's IsBDPhone: strip spaces and dashes, drop a "+"
 * and a "88" country prefix, then 11 digits 01[3-9]XXXXXXXX.
 * "01712-345678", "+8801712345678" and "8801712345678" are all fine.
 */
export function isBDPhone(raw: string): boolean {
  let p = raw.trim().replace(/[\s-]/g, '')
  if (p.startsWith('+')) p = p.slice(1)
  if (p.startsWith('880')) p = p.slice(2)
  return /^01[3-9]\d{8}$/.test(p)
}

export const studentSchema = z.object({
  full_name: z.string().trim().min(1, 'validation.required').max(150),
  full_name_bn: z.string().trim().max(150),
  date_of_birth: optionalDate,
  gender: z.enum(GENDERS, { error: 'validation.required' }),
  blood_group: z.union([z.literal(''), z.enum(BLOOD_GROUPS)]),
  religion: z.string().trim().max(50),
  birth_registration_no: z.union([z.literal(''), z.string().regex(/^\d{17}$/, 'validation.birthReg')]),
  phone: z.string().trim().max(20),
  email: optionalEmail,
  present_address: z.string().trim().max(500),
  permanent_address: z.string().trim().max(500),
  admission_date: optionalDate,
  status: z.enum(STUDENT_STATUSES),
})
export type StudentValues = z.infer<typeof studentSchema>

export const emptyStudent: StudentValues = {
  full_name: '',
  full_name_bn: '',
  date_of_birth: '',
  gender: '' as never, // nothing chosen yet; the schema requires a choice
  blood_group: '',
  religion: '',
  birth_registration_no: '',
  phone: '',
  email: '',
  present_address: '',
  permanent_address: '',
  admission_date: '',
  status: 'active',
}

/** Form values -> API body: empty optional dates / email become null. */
export function toStudentInput(v: StudentValues): StudentInput {
  return {
    ...v,
    date_of_birth: v.date_of_birth || null,
    email: v.email || null,
    admission_date: v.admission_date || null,
  }
}

/** API student -> form values (null -> ""). */
export function fromStudent(s: {
  [K in keyof StudentValues]?: unknown
}): StudentValues {
  const str = (v: unknown) => (typeof v === 'string' ? v : '')
  return {
    full_name: str(s.full_name),
    full_name_bn: str(s.full_name_bn),
    date_of_birth: str(s.date_of_birth),
    gender: str(s.gender) as StudentValues['gender'],
    blood_group: str(s.blood_group) as StudentValues['blood_group'],
    religion: str(s.religion),
    birth_registration_no: str(s.birth_registration_no),
    phone: str(s.phone),
    email: str(s.email),
    present_address: str(s.present_address),
    permanent_address: str(s.permanent_address),
    admission_date: str(s.admission_date),
    status: (str(s.status) || 'active') as StudentValues['status'],
  }
}

export const guardianSchema = z.object({
  full_name: z.string().trim().min(1, 'validation.required').max(150),
  full_name_bn: z.string().trim().max(150),
  phone: z.string().trim().refine(isBDPhone, 'validation.bdPhone'),
  email: optionalEmail,
  occupation: z.string().trim().max(100),
  nid: z.string().trim().max(20),
  address: z.string().trim().max(500),
})
export type GuardianValues = z.infer<typeof guardianSchema>

export const emptyGuardian: GuardianValues = {
  full_name: '',
  full_name_bn: '',
  phone: '',
  email: '',
  occupation: '',
  nid: '',
  address: '',
}

export function toGuardianInput(v: GuardianValues): GuardianInput {
  return { ...v, email: v.email || null }
}

export const roll = z
  .number({ error: 'validation.rollRange' })
  .int('validation.rollRange')
  .min(1, 'validation.rollRange')
  .max(9999, 'validation.rollRange')

export const placementSchema = z.object({
  section_id: z.string().min(1, 'validation.required'),
  roll,
})
export type PlacementValues = z.infer<typeof placementSchema>
