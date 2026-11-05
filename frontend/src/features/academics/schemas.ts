import { z } from 'zod'

// Messages are i18n keys, translated by TextField. Limits match openapi.yaml.

/** register(name, intInput): "" -> undefined, "12" -> 12 (zod then checks it). */
export const intInput = {
  setValueAs: (v: unknown) => (v === '' || v === null || v === undefined ? undefined : Number(v)),
}
/** Like intInput, but "" -> null (e.g. capacity: empty = no limit). */
export const nullableIntInput = {
  setValueAs: (v: unknown) => (v === '' || v === null || v === undefined ? null : Number(v)),
}

const int = (min: number, max: number) =>
  z
    .number({ error: 'validation.wholeNumber' })
    .int('validation.wholeNumber')
    .min(min, 'validation.between')
    .max(max, 'validation.between')

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'validation.date')

export const yearSchema = z
  .object({ name: z.string().trim().min(1, 'validation.required').max(50), start_date: date, end_date: date })
  .refine((v) => v.end_date > v.start_date, { path: ['end_date'], message: 'validation.endAfterStart' })
export type YearValues = z.infer<typeof yearSchema>

export const classSchema = z.object({
  name: z.string().trim().min(1, 'validation.required').max(50),
  numeric_level: int(-5, 20),
})
export type ClassValues = z.infer<typeof classSchema>
export const LEVEL_RANGE = { min: -5, max: 20 }

export const sectionSchema = z.object({
  name: z.string().trim().min(1, 'validation.required').max(30),
  capacity: int(1, 500).nullable(),
})
export type SectionValues = z.infer<typeof sectionSchema>
export const CAPACITY_RANGE = { min: 1, max: 500 }

const marks = int(0, 1000)
const PARTS = ['cq', 'mcq', 'practical'] as const

/** The six marks of a scheme (subjects, exam subjects), 0..1000 each. */
export const schemeShape = {
  cq_full_marks: marks,
  cq_pass_marks: marks,
  mcq_full_marks: marks,
  mcq_pass_marks: marks,
  practical_full_marks: marks,
  practical_pass_marks: marks,
}
type Scheme = { [K in keyof typeof schemeShape]: number }

/** The API's scheme rules: pass <= full per part, and at least one part with full marks. */
export function checkScheme(v: Scheme, ctx: z.RefinementCtx) {
  for (const p of PARTS) {
    if (v[`${p}_pass_marks`] > v[`${p}_full_marks`]) {
      ctx.addIssue({ code: 'custom', path: [`${p}_pass_marks`], message: 'validation.passOverFull' })
    }
  }
  if (PARTS.every((p) => v[`${p}_full_marks`] === 0)) {
    ctx.addIssue({ code: 'custom', path: ['cq_full_marks'], message: 'validation.needOnePart' })
  }
}

export const subjectSchema = z
  .object({
    code: z.string().trim().min(1, 'validation.required').max(20),
    name: z.string().trim().min(1, 'validation.required').max(100),
    name_bn: z.string().trim().max(100),
    ...schemeShape,
  })
  .superRefine(checkScheme)
export type SubjectValues = z.infer<typeof subjectSchema>
export const MARK_PARTS = PARTS
export const MARKS_RANGE = { min: 0, max: 1000 }
