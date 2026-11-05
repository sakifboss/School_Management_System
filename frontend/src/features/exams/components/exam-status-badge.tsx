import { Lock } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { Badge } from '@/components/ui/badge'

import type { Exam } from '../api'

/** Draft (marks can be entered) or published (results out, marks locked). */
export function ExamStatusBadge({ status }: { status: Exam['status'] }) {
  const { t } = useTranslation()
  return status === 'published' ? (
    <Badge className="bg-emerald-100 text-emerald-900 dark:bg-emerald-500/15 dark:text-emerald-200">
      <Lock className="size-3" aria-hidden />
      {t('exams.status.published')}
    </Badge>
  ) : (
    <Badge variant="outline">{t('exams.status.draft')}</Badge>
  )
}
