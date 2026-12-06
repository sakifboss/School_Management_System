import { useTranslation } from 'react-i18next'

import { useGenericError } from '@/features/auth/components/use-generic-error'
import { isApiError } from '@/lib/api/errors'

const CODES = [
  'duplicate',
  'staff_has_assignments',
  'account_exists',
  'email_taken',
  'user_already_linked',
  'subject_already_assigned',
  'class_teacher_not_found',
  'no_active_academic_year',
  'not_staff',
  'photo_not_found',
  'storage_unavailable',
  'payload_too_large',
] as const

/** bn/en messages for the staff API's error codes (openapi.yaml). */
export function useStaffError() {
  const { t } = useTranslation()
  const generic = useGenericError()
  const codes = Object.fromEntries(CODES.map((c) => [c, t(`staff.errors.${c}`)])) as Record<string, string>
  return {
    codes,
    message: (err: unknown) => (isApiError(err) && codes[err.code]) || generic(err),
  }
}
