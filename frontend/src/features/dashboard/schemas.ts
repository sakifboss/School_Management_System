import { z } from 'zod'

// Messages are i18n keys, translated by the fields. The API allows at most 366 days.

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'validation.date')

const DAY_MS = 86_400_000
const days = (from: string, to: string) => (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS

export const feePeriodSchema = z
  .object({ from: date, to: date })
  .refine((v) => v.to >= v.from, { path: ['to'], message: 'dashboard.period.toBeforeFrom' })
  .refine((v) => days(v.from, v.to) <= 365, { path: ['to'], message: 'dashboard.period.tooLong' })
export type FeePeriodValues = z.infer<typeof feePeriodSchema>
