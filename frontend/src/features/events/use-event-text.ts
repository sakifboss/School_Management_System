import { useTranslation } from 'react-i18next'

import { formatDate } from '@/lib/format/dates'
import { localizeDigits } from '@/lib/format/numerals'

import type { SchoolEvent } from './api'

/** "21 Mar 2026 · 10:00–12:00", "15 Mar 2026 – 16 Mar 2026 · All day". */
export function useEventWhen() {
  const { t, i18n } = useTranslation()
  const lang = i18n.language
  return (e: Pick<SchoolEvent, 'start_date' | 'end_date' | 'all_day' | 'start_time' | 'end_time'>) => {
    const days =
      e.start_date === e.end_date
        ? formatDate(e.start_date, lang)
        : `${formatDate(e.start_date, lang)} – ${formatDate(e.end_date, lang)}`
    const time =
      e.all_day || !e.start_time || !e.end_time
        ? t('events.allDay')
        : localizeDigits(`${e.start_time}–${e.end_time}`, lang)
    return `${days} · ${time}`
  }
}

/** "Everyone" or "Teachers, Guardians". */
export function useEventAudience() {
  const { t } = useTranslation()
  return (e: Pick<SchoolEvent, 'audience_roles'>) =>
    e.audience_roles.length === 0
      ? t('notices.audience.everyone')
      : e.audience_roles.map((r) => t(`notices.roles.${r}` as never)).join(', ')
}
