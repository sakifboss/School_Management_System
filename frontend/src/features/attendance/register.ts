import type { AttendanceEntry, AttendanceRecord, AttendanceRegister } from './api'

/**
 * Register editing, kept out of the component so it can be unit tested.
 *
 * What's saved lives in Query (the API's register). The user's changes live
 * in a `Draft`, keyed by enrollment id. A student nobody marked yet starts
 * as "present" (all-present default), so on a new day the teacher only
 * touches the absent and late ones. A change back to the starting value is
 * dropped, so "dirty" always means "differs from what you'd save anyway".
 */
export const STATUSES = ['present', 'absent', 'late', 'leave'] as const
export type Status = (typeof STATUSES)[number]

/** Tap / Space: present -> absent -> late -> leave -> present. */
export function nextStatus(s: Status): Status {
  return STATUSES[(STATUSES.indexOf(s) + 1) % STATUSES.length]!
}

/** Keys that set a status directly (both layouts type Latin letters here). */
export const STATUS_KEYS: Record<string, Status> = {
  p: 'present',
  a: 'absent',
  l: 'late',
  v: 'leave',
  '1': 'present',
  '2': 'absent',
  '3': 'late',
  '4': 'leave',
}

export type Draft = Record<string, { status?: Status; remarks?: string }>

type Entry = Pick<AttendanceEntry, 'enrollment_id' | 'status' | 'remarks'>

export const startStatus = (e: Entry): Status => (e.status as Status | null) ?? 'present'

export function statusOf(e: Entry, draft: Draft): Status {
  return draft[e.enrollment_id]?.status ?? startStatus(e)
}

export function remarksOf(e: Entry, draft: Draft): string {
  return draft[e.enrollment_id]?.remarks ?? e.remarks
}

function setField(draft: Draft, e: Entry, patch: { status?: Status; remarks?: string }): Draft {
  const row = { ...draft[e.enrollment_id], ...patch }
  if (row.status === startStatus(e)) delete row.status
  if (row.remarks === e.remarks) delete row.remarks
  const next = { ...draft }
  if (row.status === undefined && row.remarks === undefined) delete next[e.enrollment_id]
  else next[e.enrollment_id] = row
  return next
}

export const setStatus = (draft: Draft, e: Entry, status: Status) => setField(draft, e, { status })
export const setRemarks = (draft: Draft, e: Entry, remarks: string) => setField(draft, e, { remarks })

/** Everyone present (keeps remarks). */
export function allPresent(entries: readonly Entry[], draft: Draft): Draft {
  return entries.reduce((d, e) => setStatus(d, e, 'present'), draft)
}

export const changeCount = (draft: Draft) => Object.keys(draft).length

/** Counts shown in the save bar, from what is on screen. */
export function countStatuses(entries: readonly Entry[], draft: Draft): Record<Status, number> {
  const out: Record<Status, number> = { present: 0, absent: 0, late: 0, leave: 0 }
  for (const e of entries) out[statusOf(e, draft)]++
  return out
}

/** The PUT body: every student, so the whole register is saved. */
export function toRecords(entries: readonly Entry[], draft: Draft): AttendanceRecord[] {
  return entries.map((e) => {
    const remarks = remarksOf(e, draft).trim()
    return { enrollment_id: e.enrollment_id, status: statusOf(e, draft), ...(remarks ? { remarks } : {}) }
  })
}

/**
 * The register as it will look after saving `records` (for the optimistic
 * update). Counts are just tallies; the percentage stays the API's until its
 * answer arrives a moment later.
 */
export function applyRecords(reg: AttendanceRegister, records: readonly AttendanceRecord[]): AttendanceRegister {
  const by = new Map(records.map((r) => [r.enrollment_id, r]))
  const entries = reg.entries.map((e) => {
    const r = by.get(e.enrollment_id)
    return r ? { ...e, status: r.status, remarks: r.remarks ?? '' } : e
  })
  const summary = { ...reg.summary, present: 0, absent: 0, late: 0, leave: 0, marked: 0 }
  for (const e of entries)
    if (e.status) {
      summary[e.status]++
      summary.marked++
    }
  return { ...reg, entries, summary, unmarked: entries.filter((e) => !e.status).length }
}
