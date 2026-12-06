import { z } from 'zod'

import type { Staff, StaffInput } from './api'

// Messages are i18n keys (TextField / SelectField translate them).
// Limits follow openapi.yaml (StaffInput and the account request).

export const STAFF_TYPES = ['teacher', 'admin', 'accountant', 'librarian', 'support'] as const
export const STAFF_STATUSES = ['active', 'on_leave', 'resigned', 'retired'] as const
export const STAFF_GENDERS = ['male', 'female', 'other'] as const

const optionalDate = z.union([z.literal(''), z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'validation.date')])
const optionalEmail = z.union([z.literal(''), z.string().trim().email('validation.email').max(254)])

export const staffSchema = z.object({
  employee_code: z.string().trim().min(1, 'validation.required').max(30),
  full_name: z.string().trim().min(1, 'validation.required').max(150),
  full_name_bn: z.string().trim().max(150),
  staff_type: z.enum(STAFF_TYPES, { error: 'validation.required' }),
  designation: z.string().trim().max(100),
  gender: z.enum(STAFF_GENDERS, { error: 'validation.required' }),
  phone: z.string().trim().max(20),
  email: optionalEmail,
  date_of_birth: optionalDate,
  joining_date: optionalDate,
  nid: z.string().trim().max(20),
  qualification: z.string().trim().max(200),
  address: z.string().trim().max(500),
  status: z.enum(STAFF_STATUSES),
})
export type StaffValues = z.infer<typeof staffSchema>

export const emptyStaff: StaffValues = {
  employee_code: '',
  full_name: '',
  full_name_bn: '',
  staff_type: 'teacher',
  designation: '',
  gender: '' as never, // nothing chosen yet; the schema requires a choice
  phone: '',
  email: '',
  date_of_birth: '',
  joining_date: '',
  nid: '',
  qualification: '',
  address: '',
  status: 'active',
}

/** Form values -> API body: empty optional dates / email become null. */
export function toStaffInput(v: StaffValues): StaffInput {
  return {
    ...v,
    email: v.email || null,
    date_of_birth: v.date_of_birth || null,
    joining_date: v.joining_date || null,
  }
}

/** API staff record -> form values (null -> ""). */
export function fromStaff(s: Staff): StaffValues {
  return {
    employee_code: s.employee_code,
    full_name: s.full_name,
    full_name_bn: s.full_name_bn,
    staff_type: s.staff_type,
    designation: s.designation,
    gender: s.gender as StaffValues['gender'],
    phone: s.phone,
    email: s.email ?? '',
    date_of_birth: s.date_of_birth ?? '',
    joining_date: s.joining_date ?? '',
    nid: s.nid,
    qualification: s.qualification,
    address: s.address,
    status: s.status,
  }
}

/** Support staff don't get logins (the API answers 422 for them). */
export const canHaveLogin = (s: Pick<Staff, 'staff_type' | 'has_login'>) => !s.has_login && s.staff_type !== 'support'

/** Only active teachers and admin staff can be given classes (same rule as the API). */
export const canTeach = (s: Pick<Staff, 'staff_type' | 'status'>) =>
  (s.staff_type === 'teacher' || s.staff_type === 'admin') && s.status === 'active'

export const accountSchema = z.object({
  email: z.string().trim().min(1, 'validation.required').email('validation.email').max(254),
  password: z.string().min(8, 'validation.passwordMin').max(72, 'validation.passwordMax'),
})
export type AccountValues = z.infer<typeof accountSchema>

/** My Profile: the contact fields a staff member may change (PUT /staff/me). */
export const contactSchema = z.object({
  phone: z.string().trim().max(20),
  address: z.string().trim().max(500),
  qualification: z.string().trim().max(300),
})
export type ContactValues = z.infer<typeof contactSchema>

export const fromStaffContact = (s: Pick<Staff, 'phone' | 'address' | 'qualification'>): ContactValues => ({
  phone: s.phone,
  address: s.address,
  qualification: s.qualification,
})
