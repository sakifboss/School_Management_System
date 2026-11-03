import { z } from 'zod'

// Messages are i18n keys, translated when shown (see TextField). The limits
// match the backend: email <= 254, password 8..72 (bcrypt's limit).

const email = z.string().trim().min(1, 'validation.required').max(254, 'validation.email').email('validation.email')
const newPassword = z.string().min(8, 'validation.passwordMin').max(72, 'validation.passwordMax')

export const loginSchema = z.object({
  email,
  password: z.string().min(1, 'validation.required').max(72, 'validation.passwordMax'),
})
export type LoginValues = z.infer<typeof loginSchema>

export const forgotSchema = z.object({ email })
export type ForgotValues = z.infer<typeof forgotSchema>

export const resetSchema = z
  .object({ new_password: newPassword, confirm_password: z.string() })
  .refine((v) => v.new_password === v.confirm_password, {
    path: ['confirm_password'],
    message: 'validation.passwordsDiffer',
  })
export type ResetValues = z.infer<typeof resetSchema>

export const changeSchema = z
  .object({
    current_password: z.string().min(1, 'validation.required').max(72, 'validation.passwordMax'),
    new_password: newPassword,
    confirm_password: z.string(),
  })
  .refine((v) => v.new_password === v.confirm_password, {
    path: ['confirm_password'],
    message: 'validation.passwordsDiffer',
  })
  .refine((v) => v.new_password !== v.current_password, { path: ['new_password'], message: 'validation.sameAsCurrent' })
export type ChangeValues = z.infer<typeof changeSchema>
