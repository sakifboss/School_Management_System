import { useTranslation } from 'react-i18next'

import type { Notice } from './api'

/** "Teachers, Guardians · Class 6 · A" / "Everyone · Whole school". */
export function useAudienceText() {
  const { t } = useTranslation()
  return (n: Pick<Notice, 'audience_roles' | 'class_name' | 'section_name'>) => {
    const who =
      n.audience_roles.length === 0
        ? t('notices.audience.everyone')
        : n.audience_roles.map((r) => t(`notices.roles.${r}` as never)).join(', ')
    const where = n.class_name
      ? [n.class_name, n.section_name].filter(Boolean).join(' · ')
      : t('notices.audience.wholeSchool')
    return `${who} · ${where}`
  }
}
