import { useTranslation } from 'react-i18next'

import { useGenericError } from '@/features/auth/components/use-generic-error'
import { isApiError } from '@/lib/api/errors'

const CODES = ['event_not_found'] as const

/** bn/en messages for the events API's error codes (openapi.yaml). */
export function useEventsError() {
  const { t } = useTranslation()
  const generic = useGenericError()
  const codes = Object.fromEntries(CODES.map((c) => [c, t(`events.errors.${c}`)])) as Record<string, string>
  return {
    codes,
    message: (err: unknown) => (isApiError(err) && codes[err.code] ? codes[err.code]! : generic(err)),
  }
}
