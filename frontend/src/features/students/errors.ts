import { useTranslation } from 'react-i18next'

import { useGenericError } from '@/features/auth/components/use-generic-error'
import { isApiError } from '@/lib/api/errors'

const CODES = [
  'roll_taken',
  'duplicate',
  'guardian_already_linked',
  'last_guardian',
  'enrollment_not_active',
  'already_enrolled',
  'section_not_assigned',
  'import_failed',
  'account_exists',
  'email_taken',
] as const

/** bn/en messages for the students API's error codes (openapi.yaml). */
export function useStudentsError() {
  const { t } = useTranslation()
  const generic = useGenericError()
  const codes = Object.fromEntries(CODES.map((c) => [c, t(`students.errors.${c}`)])) as Record<string, string>
  return {
    codes,
    message: (err: unknown) => (isApiError(err) && codes[err.code]) || generic(err),
  }
}
