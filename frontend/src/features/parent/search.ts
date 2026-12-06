import { z } from 'zod'

/** ?student=<uuid>: which child a Parents panel page shows (bad values are dropped). */
export const studentSearch = z.string().uuid().optional().catch(undefined)

/** ?month=YYYY-MM (bad values are dropped: the page shows this month). */
export const monthSearch = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
  .optional()
  .catch(undefined)
