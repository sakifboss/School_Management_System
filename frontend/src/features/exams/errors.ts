import { useTranslation } from 'react-i18next'

import { useGenericError } from '@/features/auth/components/use-generic-error'
import { isApiError } from '@/lib/api/errors'

const CODES = [
  'exam_not_found',
  'exam_subject_not_found',
  'result_not_found',
  'exam_locked',
  'exam_not_published',
  'exam_already_published',
  'exam_has_marks',
  'subject_not_assigned',
  'section_not_assigned',
  'marks_missing',
  'pdf_unavailable',
  'no_active_academic_year',
  'duplicate',
] as const

/** bn/en messages for the exams API's error codes (openapi.yaml). */
export function useExamsError() {
  const { t } = useTranslation()
  const generic = useGenericError()
  const codes = Object.fromEntries(CODES.map((c) => [c, t(`exams.errors.${c}`)])) as Record<string, string>
  return {
    codes,
    /** 409 duplicate puts the reason on the name field. */
    fieldCodes: { duplicate: t('exams.errors.duplicate') },
    message: (err: unknown) => (isApiError(err) && codes[err.code] ? codes[err.code]! : generic(err)),
  }
}
