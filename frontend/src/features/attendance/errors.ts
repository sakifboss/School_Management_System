import { useTranslation } from 'react-i18next'

import { useGenericError } from '@/features/auth/components/use-generic-error'
import { fieldErrors, isApiError } from '@/lib/api/errors'

const CODES = ['section_not_assigned', 'past_edit_forbidden', 'no_active_academic_year', 'section_not_found'] as const

/** bn/en messages for the attendance API's error codes (openapi.yaml). */
export function useAttendanceError() {
  const { t } = useTranslation()
  const generic = useGenericError()
  const codes = Object.fromEntries(CODES.map((c) => [c, t(`attendance.errors.${c}`)])) as Record<string, string>
  return {
    codes,
    message: (err: unknown) => {
      if (isApiError(err) && codes[err.code]) return codes[err.code]!
      // 422 on the date: in the future, or outside the active academic year.
      if (fieldErrors(err).date) return t('attendance.errors.bad_date')
      return generic(err)
    },
  }
}
