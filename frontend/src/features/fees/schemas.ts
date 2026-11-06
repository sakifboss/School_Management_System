import { z } from 'zod'

import { parseTaka } from '@/lib/format/money'

// Messages are i18n keys, translated by the fields. Limits match openapi.yaml.
// Amounts are typed in taka and sent as integer poisha (parseTaka, no floats).

export const FREQUENCIES = ['monthly', 'yearly'] as const
export const METHODS = ['cash', 'bank'] as const

const taka = z.string().refine((v) => parseTaka(v) !== null, 'fees.validation.amount')
const positiveTaka = taka.refine((v) => (parseTaka(v) ?? 0) > 0, 'fees.validation.positive')
const reason = z.string().trim().min(3, 'fees.validation.reasonShort').max(300, 'fees.validation.reasonLong')

export const headSchema = z.object({
  name: z.string().trim().min(1, 'validation.required').max(100),
  name_bn: z.string().trim().max(100),
})
export type HeadValues = z.infer<typeof headSchema>

export const structureSchema = z.object({
  class_id: z.string().min(1, 'validation.required'),
  fee_head_id: z.string().min(1, 'validation.required'),
  amount: positiveTaka,
  frequency: z.enum(FREQUENCIES),
})
export type StructureValues = z.infer<typeof structureSchema>

/** A payment of at most `due` poisha (the API checks again under a row lock). */
export function paymentSchema(due: number) {
  return z.object({
    amount: positiveTaka.refine((v) => (parseTaka(v) ?? 0) <= due, 'fees.validation.overDue'),
    method: z.enum(METHODS),
    reference: z.string().trim().max(100),
    notes: z.string().trim().max(300),
  })
}
export type PaymentValues = z.infer<ReturnType<typeof paymentSchema>>

/** The new total discount: 0 removes it; discount + paid can't pass the total (`max`). */
export function discountSchema(max: number) {
  return z.object({
    amount: taka.refine((v) => (parseTaka(v) ?? 0) <= max, 'fees.validation.overMax'),
    reason,
  })
}
export type DiscountValues = z.infer<ReturnType<typeof discountSchema>>

export const cancelSchema = z.object({ reason })
export type CancelValues = z.infer<typeof cancelSchema>

export const generateSchema = z.object({
  month: z.string().regex(/^\d{4}-\d{2}$/, 'validation.required'),
  class_id: z.string(),
  due_day: z
    .number({ error: 'validation.wholeNumber' })
    .int('validation.wholeNumber')
    .min(1, 'validation.between')
    .max(28, 'validation.between'),
})
export type GenerateValues = z.infer<typeof generateSchema>
