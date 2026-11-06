import { describe, expect, it } from 'vitest'

import type { Entry } from './api'
import { bySlot, cellError, dropId, moveBody, parseDropId, periodTime, slotKey } from './grid'

const entry = (over: Partial<Entry>): Entry => ({
  id: 'e1',
  academic_year_id: 'y',
  day: 'sun',
  period_id: 'p1',
  period_name: '1st period',
  start_time: '08:00',
  end_time: '08:45',
  class_id: 'c6',
  class_name: 'Class 6',
  section_id: 's6a',
  section_name: 'A',
  subject_id: 'm',
  subject_code: '109',
  subject_name: 'Mathematics',
  staff_id: 'k',
  staff_name: 'Karim Hossain',
  room_id: 'r1',
  room_name: 'Room 101',
  ...over,
})

describe('timetable grid helpers', () => {
  it('groups classes by day and period', () => {
    const m = bySlot([entry({}), entry({ id: 'e2', day: 'mon' }), entry({ id: 'e3' })])
    expect(m.get(slotKey('sun', 'p1'))!.map((e) => e.id)).toEqual(['e1', 'e3'])
    expect(m.get(slotKey('mon', 'p1'))).toHaveLength(1)
    expect(m.get(slotKey('tue', 'p1'))).toBeUndefined()
  })

  it('a move keeps everything but the slot', () => {
    expect(moveBody(entry({}), 'wed', 'p3')).toEqual({
      day: 'wed',
      period_id: 'p3',
      section_id: 's6a',
      subject_id: 'm',
      staff_id: 'k',
      room_id: 'r1',
    })
  })

  it('drop ids carry the slot and nothing else parses', () => {
    expect(parseDropId(dropId('thu', '01928100-0000-7000-8000-000000000002'))).toEqual({
      day: 'thu',
      periodId: '01928100-0000-7000-8000-000000000002',
    })
    expect(parseDropId('e1')).toBeNull()
    expect(parseDropId('slot:monday|x')).toBeNull()
  })

  it('a refused move points at the slot it aimed at', () => {
    const c = { kind: 'teacher' as const, message: 'busy', entry: entry({}) }
    expect(cellError('sun', 'p2', [c])).toEqual({ key: 'sun|p2', conflicts: [c] })
    expect(periodTime({ start_time: '08:00', end_time: '08:45' })).toBe('08:00–08:45')
  })
})
