import { useTranslation } from 'react-i18next'

import { useGenericError } from '@/features/auth/components/use-generic-error'
import { isApiError } from '@/lib/api/errors'

/** Messages for the emergency contacts API's error codes (openapi.yaml). */
export function useEmergencyError() {
  const { t } = useTranslation()
  const generic = useGenericError()
  const known: Record<string, string> = {
    too_many_contacts: t('emergency.errors.tooMany'),
    contact_not_found: t('emergency.errors.notFound'),
  }
  return {
    codes: known,
    message: (err: unknown) => (isApiError(err) && known[err.code]) || generic(err),
  }
}
