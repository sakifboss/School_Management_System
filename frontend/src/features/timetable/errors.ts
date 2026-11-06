import { useTranslation } from 'react-i18next'

import { useGenericError } from '@/features/auth/components/use-generic-error'
import { isApiError } from '@/lib/api/errors'

const CODES = [
  'period_not_found',
  'room_not_found',
  'timetable_entry_not_found',
  'period_in_use',
  'room_in_use',
  'pdf_unavailable',
  'no_active_academic_year',
  'section_not_found',
  'staff_not_found',
] as const

/**
 * bn/en messages for the timetable API's error codes (openapi.yaml). A
 * timetable_clash keeps the API's own sentences (they name the teacher,
 * class and slot), so it is shown as sent.
 */
export function useTimetableError() {
  const { t } = useTranslation()
  const generic = useGenericError()
  const codes = Object.fromEntries(CODES.map((c) => [c, t(`timetable.errors.${c}`)])) as Record<string, string>
  return {
    codes,
    message: (err: unknown) => {
      if (isApiError(err) && err.code === 'timetable_clash') return err.message
      return isApiError(err) && codes[err.code] ? codes[err.code]! : generic(err)
    },
  }
}
