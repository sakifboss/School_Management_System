import { useTranslation } from 'react-i18next'

import { isApiError } from '@/lib/api/errors'
import { useGenericError } from '@/features/auth/components/use-generic-error'

/**
 * Messages for the academics API's 409 conflict codes (openapi.yaml), so a
 * blocked delete says why, in the user's language.
 */
export function useAcademicsError() {
  const { t } = useTranslation()
  const generic = useGenericError()
  const known: Record<string, string> = {
    academic_year_active: t('academics.years.errors.active'),
    academic_year_in_use: t('academics.years.errors.inUse'),
    class_has_sections: t('academics.classes.errors.hasSections'),
    section_in_use: t('academics.classes.errors.sectionInUse'),
    subject_in_use: t('academics.subjects.errors.inUse'),
  }
  return {
    /** For applyApiErrors' `codes`. */
    codes: known,
    /** For applyApiErrors' `fieldCodes`. */
    fieldCodes: { duplicate: t('validation.alreadyUsed') },
    /** One message for a toast. */
    message: (err: unknown) => (isApiError(err) && known[err.code]) || generic(err),
    generic,
  }
}
