import { z } from 'zod'

import { CATEGORIES } from './api'

// Messages are i18n keys, translated by TextField. Limits match openapi.yaml.

/** 3 to 15 digits; spaces or dashes inside; an optional leading +. */
const phone = z
  .string()
  .trim()
  .refine((v) => /^\+?[0-9][0-9 -]*[0-9]$/.test(v), 'validation.phoneNumber')
  .refine((v) => {
    const digits = v.replace(/\D/g, '').length
    return digits >= 3 && digits <= 15
  }, 'validation.phoneNumber')

export const contactSchema = z.object({
  name: z.string().trim().min(1, 'validation.required').max(100, 'validation.maxChars'),
  name_bn: z.string().trim().max(100, 'validation.maxChars'),
  phone,
  category: z.enum(CATEGORIES),
  notes: z.string().trim().max(300, 'validation.maxChars'),
})
export type ContactValues = z.infer<typeof contactSchema>
