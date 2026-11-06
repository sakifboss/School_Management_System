import type { Conflict, Day, Entry, EntryInput, Period } from './api'

/** A day x period square of the grid. */
export const slotKey = (day: string, periodId: string) => `${day}|${periodId}`

/** The classes of a routine by slot (a teacher or room view has at most one per slot). */
export function bySlot(entries: readonly Entry[]): Map<string, Entry[]> {
  const out = new Map<string, Entry[]>()
  for (const e of entries) {
    const k = slotKey(e.day, e.period_id)
    out.set(k, [...(out.get(k) ?? []), e])
  }
  return out
}

/** The request body to put an existing class into another slot (drag and drop). */
export function moveBody(e: Entry, day: Day, periodId: string): EntryInput {
  return {
    day,
    period_id: periodId,
    section_id: e.section_id,
    subject_id: e.subject_id,
    staff_id: e.staff_id,
    room_id: e.room_id,
  }
}

/** A refused save: the slot it aimed at and its conflicts, shown on that cell. */
export type CellError = { key: string; conflicts: Conflict[] }

export function cellError(day: string, periodId: string, conflicts: readonly Conflict[]): CellError {
  return { key: slotKey(day, periodId), conflicts: [...conflicts] }
}

/** Drop ids carry the slot: "slot:<day>|<periodId>". */
export const dropId = (day: string, periodId: string) => `slot:${slotKey(day, periodId)}`

export function parseDropId(id: string): { day: Day; periodId: string } | null {
  const m = /^slot:([a-z]{3})\|(.+)$/.exec(id)
  return m ? { day: m[1] as Day, periodId: m[2]! } : null
}

/** "08:00–08:45". */
export const periodTime = (p: Pick<Period, 'start_time' | 'end_time'>) => `${p.start_time}–${p.end_time}`
