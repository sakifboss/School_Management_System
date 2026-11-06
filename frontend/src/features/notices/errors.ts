import { useTranslation } from 'react-i18next'

import { useGenericError } from '@/features/auth/components/use-generic-error'
import { isApiError } from '@/lib/api/errors'

const CODES = ['notice_not_found', 'attachment_not_found', 'too_many_attachments', 'payload_too_large'] as const

/** bn/en messages for the notices API's error codes (openapi.yaml). */
export function useNoticesError() {
  const { t } = useTranslation()
  const generic = useGenericError()
  const codes = Object.fromEntries(CODES.map((c) => [c, t(`notices.errors.${c}`)])) as Record<string, string>
  return {
    codes,
    message: (err: unknown) => (isApiError(err) && codes[err.code] ? codes[err.code]! : generic(err)),
  }
}
