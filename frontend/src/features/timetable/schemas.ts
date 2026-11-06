import { z } from 'zod'

// Messages are i18n keys, translated by the fields. Limits match openapi.yaml.

export const DAYS = ['sat', 'sun', 'mon', 'tue', 'wed', 'thu', 'fri'] as const

const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'timetable.validation.time')

export const periodSchema = z
  .object({
    name: z.string().trim().min(1, 'validation.required').max(50),
    start_time: clock,
    end_time: clock,
    is_break: z.boolean(),
  })
  // Same-format "HH:MM" strings compare like times.
  .refine((v) => v.end_time > v.start_time, { path: ['end_time'], message: 'timetable.validation.endAfterStart' })
export type PeriodValues = z.infer<typeof periodSchema>

export const roomSchema = z.object({
  name: z.string().trim().min(1, 'validation.required').max(50),
  capacity: z
    .number({ error: 'validation.wholeNumber' })
    .int('validation.wholeNumber')
    .min(1, 'validation.between')
    .max(1000, 'validation.between')
    .nullable(),
})
export type RoomValues = z.infer<typeof roomSchema>

/** Add or change a class in a section's routine. */
export const entrySchema = z.object({
  day: z.enum(DAYS),
  period_id: z.string().min(1, 'validation.required'),
  subject_id: z.string().min(1, 'validation.required'),
  staff_id: z.string().min(1, 'validation.required'),
  room_id: z.string(),
})
export type EntryValues = z.infer<typeof entrySchema>
