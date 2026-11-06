import { useTranslation } from 'react-i18next'

import type { Conflict } from './api'

/**
 * A clash as a sentence in the UI language, built from the API's conflict
 * (kind + the entry already in the slot), e.g. "Karim Hossain already
 * teaches Class 6 · B (Mathematics) on Sunday, 2nd period".
 */
export function useConflictText() {
  const { t } = useTranslation()
  return (c: Conflict) => {
    const e = c.entry
    const vars = {
      teacher: e.staff_name,
      room: e.room_name,
      section: `${e.class_name} · ${e.section_name}`,
      subject: e.subject_name,
      slot: `${t(`timetable.days.${e.day}`)}, ${e.period_name}`,
    }
    return t(`timetable.clash.${c.kind}`, vars)
  }
}
