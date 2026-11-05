import { describe, expect, it } from 'vitest'

import type { AttendanceRegister } from './api'
import { monthRange, monthsUpTo, shiftDate } from './months'
import {
  allPresent,
  applyRecords,
  changeCount,
  countStatuses,
  nextStatus,
  setRemarks,
  setStatus,
  statusOf,
  toRecords,
  type Draft,
} from './register'

const e = (id: string, status: 'present' | 'absent' | 'late' | 'leave' | null = null, remarks = '') => ({
  enrollment_id: id,
  status,
  remarks,
})

describe('register drafts', () => {
  it('cycles present -> absent -> late -> leave -> present', () => {
    expect(['present', 'absent', 'late', 'leave'].map((s) => nextStatus(s as never))).toEqual([
      'absent',
      'late',
      'leave',
      'present',
    ])
  })

  it('starts unmarked students as present, so a new day needs no taps for them', () => {
    const entries = [e('a'), e('b', 'absent')]
    expect(statusOf(entries[0]!, {})).toBe('present')
    expect(statusOf(entries[1]!, {})).toBe('absent')
    expect(countStatuses(entries, {})).toEqual({ present: 1, absent: 1, late: 0, leave: 0 })
  })

  it('drops a change that goes back to the starting value', () => {
    const a = e('a')
    let d: Draft = setStatus({}, a, 'absent')
    expect(changeCount(d)).toBe(1)
    d = setStatus(d, a, 'present')
    expect(d).toEqual({})
    d = setRemarks(d, a, 'fever')
    d = setRemarks(d, a, '')
    expect(d).toEqual({})
  })

  it('"all present" resets statuses but keeps remarks', () => {
    const entries = [e('a', 'absent', 'fever'), e('b')]
    let d = setStatus({}, entries[1]!, 'late')
    d = setRemarks(d, entries[0]!, 'doctor')
    d = allPresent(entries, d)
    expect(d).toEqual({ a: { status: 'present', remarks: 'doctor' } })
  })

  it('sends every student, with trimmed remarks only when given', () => {
    const entries = [e('a'), e('b', 'late', 'bus'), e('c')]
    const d = setRemarks(setStatus({}, entries[2]!, 'absent'), entries[2]!, '  fever ')
    expect(toRecords(entries, d)).toEqual([
      { enrollment_id: 'a', status: 'present' },
      { enrollment_id: 'b', status: 'late', remarks: 'bus' },
      { enrollment_id: 'c', status: 'absent', remarks: 'fever' },
    ])
  })

  it('applies records to a register for the optimistic update', () => {
    const reg = {
      entries: [
        { ...e('a'), student_id: 's', student_code: '1', full_name: 'A', full_name_bn: '', roll: 1 },
        { ...e('b'), student_id: 's', student_code: '2', full_name: 'B', full_name_bn: '', roll: 2 },
      ],
      summary: { present: 0, absent: 0, late: 0, leave: 0, marked: 0, percentage: null },
      unmarked: 2,
    } as unknown as AttendanceRegister
    const next = applyRecords(reg, [
      { enrollment_id: 'a', status: 'present' },
      { enrollment_id: 'b', status: 'absent', remarks: 'fever' },
    ])
    expect(next.entries.map((x) => [x.status, x.remarks])).toEqual([
      ['present', ''],
      ['absent', 'fever'],
    ])
    expect(next.summary).toMatchObject({ present: 1, absent: 1, marked: 2, percentage: null })
    expect(next.unmarked).toBe(0)
  })
})

describe('months', () => {
  it('lists the active year months started so far, newest first', () => {
    expect(monthsUpTo('2026-01-01', '2026-12-31', '2026-03-10')).toEqual(['2026-03', '2026-02', '2026-01'])
    expect(monthsUpTo('2025-11-01', '2026-02-28', '2027-01-01')).toEqual(['2026-02', '2026-01', '2025-12', '2025-11'])
    expect(monthsUpTo('2027-01-01', '2027-12-31', '2026-12-01')).toEqual([])
  })

  it('gives a month range capped at today, and shifts calendar days', () => {
    expect(monthRange('2026-02', '2026-03-10')).toEqual({ from: '2026-02-01', to: '2026-02-28' })
    expect(monthRange('2026-03', '2026-03-10')).toEqual({ from: '2026-03-01', to: '2026-03-10' })
    expect(shiftDate('2026-03-01', -1)).toBe('2026-02-28')
    expect(shiftDate('2026-12-31', 1)).toBe('2027-01-01')
  })
})
