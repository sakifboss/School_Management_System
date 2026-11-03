import { z } from 'zod'

import type { AdmissionRequest } from './api'
import {
  emptyGuardian,
  emptyStudent,
  guardianSchema,
  isBDPhone,
  RELATIONS,
  roll,
  studentSchema,
  toGuardianInput,
  toStudentInput,
} from './schemas'

/** One guardian on the admission form: a new person, or an existing one (a sibling's parent). */
export const guardianEntry = z
  .object({
    mode: z.enum(['new', 'existing']),
    guardian_id: z.string(),
    // Plain strings here: the guardian rules (name, phone…) run only for
    // "new" entries below. (.partial() would still apply them to empty
    // hidden fields of an "existing" entry and block the step.)
    guardian: z
      .object({
        full_name: z.string(),
        full_name_bn: z.string(),
        phone: z.string(),
        email: z.string(),
        occupation: z.string(),
        nid: z.string(),
        address: z.string(),
      })
      .partial(),
    relation: z.enum(RELATIONS),
  })
  .superRefine((g, ctx) => {
    if (g.mode === 'existing') {
      if (!g.guardian_id) ctx.addIssue({ code: 'custom', path: ['guardian_id'], message: 'validation.required' })
      return
    }
    // Validate the new guardian's fields only in "new" mode.
    const r = guardianSchema.safeParse(g.guardian)
    if (!r.success)
      for (const issue of r.error.issues) ctx.addIssue({ ...issue, path: ['guardian', ...issue.path] } as never)
  })

export const admissionSchema = z
  .object({
    student_code: z.string().trim().max(30),
    student: studentSchema,
    guardians: z.array(guardianEntry).min(1, 'validation.needGuardian'),
    /** Index into guardians of the primary contact (gets SMS). */
    primary: z.number().int().min(0),
    enrollment: z.object({
      class_id: z.string().min(1, 'validation.required'),
      section_id: z.string().min(1, 'validation.required'),
      roll,
    }),
  })
  .superRefine((v, ctx) => {
    // Two new guardians with the same phone would fail on the server.
    const seen = new Map<string, number>()
    v.guardians.forEach((g, i) => {
      if (g.mode !== 'new' || !g.guardian.phone || !isBDPhone(g.guardian.phone)) return
      const p = g.guardian.phone.replace(/[\s-]/g, '').slice(-11)
      if (seen.has(p)) {
        ctx.addIssue({
          code: 'custom',
          path: ['guardians', i, 'guardian', 'phone'],
          message: 'validation.duplicateGuardianPhone',
        })
      }
      seen.set(p, i)
    })
  })

export type AdmissionValues = z.infer<typeof admissionSchema>
export type GuardianEntry = AdmissionValues['guardians'][number]

export const newGuardianEntry = (relation: GuardianEntry['relation'] = 'father'): GuardianEntry => ({
  mode: 'new',
  guardian_id: '',
  guardian: { ...emptyGuardian },
  relation,
})

export const emptyAdmission: AdmissionValues = {
  student_code: '',
  student: { ...emptyStudent },
  guardians: [newGuardianEntry('father')],
  primary: 0,
  enrollment: { class_id: '', section_id: '', roll: undefined as never },
}

/** The form's fields per step, for step-by-step validation with trigger(). */
export const STEP_FIELDS = {
  student: ['student_code', 'student'],
  guardians: ['guardians', 'primary'],
  enrollment: ['enrollment'],
  review: [],
} as const
export const STEPS = ['student', 'guardians', 'enrollment', 'review'] as const
export type Step = (typeof STEPS)[number]

/** Form values -> POST /students/admissions body. */
export function toAdmissionRequest(v: AdmissionValues): AdmissionRequest {
  return {
    ...(v.student_code ? { student_code: v.student_code } : {}),
    student: toStudentInput({ ...v.student, status: 'active' }),
    guardians: v.guardians.map((g, i) => ({
      ...(g.mode === 'existing'
        ? { guardian_id: g.guardian_id }
        : { guardian: toGuardianInput({ ...emptyGuardian, ...g.guardian }) }),
      relation: g.relation,
      is_primary: i === v.primary,
    })),
    enrollment: v.enrollment,
  }
}

/**
 * The API names fields "student.full_name", "guardians[0].phone",
 * "enrollment.roll"; the form keeps a guardian's own fields under
 * guardians.N.guardian.*. Returns the form path for an API field.
 */
export function formPathFor(apiField: string): string {
  const m = /^guardians\.(\d+)\.(.+)$/.exec(apiField)
  if (m && m[2] !== 'relation' && m[2] !== 'is_primary' && m[2] !== 'guardian_id')
    return `guardians.${m[1]}.guardian.${m[2]}`
  return apiField
}

/** Which step shows a form path (to jump there after a server error). */
export function stepOf(path: string): Step {
  if (path.startsWith('guardians') || path === 'primary') return 'guardians'
  if (path.startsWith('enrollment')) return 'enrollment'
  return 'student'
}
