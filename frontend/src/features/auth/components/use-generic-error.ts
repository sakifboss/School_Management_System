import { useTranslation } from 'react-i18next'

import { isApiError } from '@/lib/api/errors'

/** A translated message for errors a form has no specific text for. */
export function useGenericError() {
  const { t } = useTranslation()
  return (err: unknown) => {
    if (isApiError(err) && err.isNetworkError) return t('errors.network')
    if (isApiError(err) && err.status >= 500) return t('errors.server')
    return t('common.errorTitle')
  }
}
