import { useTranslation } from 'react-i18next'

import { useGenericError } from '@/features/auth/components/use-generic-error'
import { isApiError } from '@/lib/api/errors'

const CODES = [
  'fee_head_not_found',
  'fee_structure_not_found',
  'invoice_not_found',
  'payment_not_found',
  'enrollment_not_found',
  'fee_head_in_use',
  'invoice_closed',
  'invoice_has_payments',
  'pdf_unavailable',
  'no_active_academic_year',
] as const

/** bn/en messages for the fees API's error codes (openapi.yaml). */
export function useFeesError() {
  const { t } = useTranslation()
  const generic = useGenericError()
  const codes = Object.fromEntries(CODES.map((c) => [c, t(`fees.errors.${c}`)])) as Record<string, string>
  return {
    codes,
    message: (err: unknown) => (isApiError(err) && codes[err.code] ? codes[err.code]! : generic(err)),
  }
}
