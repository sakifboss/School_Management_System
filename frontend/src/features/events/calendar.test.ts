import { describe, expect, it } from 'vitest'

import type { SchoolEvent } from './api'
import { eventsInMonth, eventsOn, gridRange, monthGrid, shiftMonth } from './calendar'
import { eventSchema, emptyEvent, toEventInput } from './schemas'

const ev = (start_date: string, end_date = start_date) => ({ start_date, end_date }) as SchoolEvent

describe('calendar helpers', () => {
  it('builds Saturday-to-Friday weeks covering the month', () => {
    // March 2026: the 1st is a Sunday, the 31st a Tuesday.
    const weeks = monthGrid('2026-03')
    expect(weeks).toHaveLength(5)
    expect(weeks.every((w) => w.length === 7)).toBe(true)
    expect(weeks[0]![0]).toEqual({ date: '2026-02-28', inMonth: false }) // a Saturday
    expect(weeks[0]![1]).toEqual({ date: '2026-03-01', inMonth: true })
    expect(weeks.at(-1)!.at(-1)).toEqual({ date: '2026-04-03', inMonth: false }) // a Friday
    expect(gridRange('2026-03')).toEqual({ from: '2026-02-28', to: '2026-04-03' })
  })

  it('starts on the 1st when the month begins on a Saturday', () => {
    expect(monthGrid('2026-08')[0]![0]).toEqual({ date: '2026-08-01', inMonth: true })
  })

  it('moves between months across years', () => {
    expect(shiftMonth('2026-12', 1)).toBe('2027-01')
    expect(shiftMonth('2026-01', -1)).toBe('2025-12')
    expect(shiftMonth('2026-03', 0)).toBe('2026-03')
  })

  it('finds the events of a day and of a month (multi-day events too)', () => {
    const fair = ev('2026-03-30', '2026-04-02')
    const day = ev('2026-03-15')
    expect(eventsOn([fair, day], '2026-04-01')).toEqual([fair])
    expect(eventsOn([fair, day], '2026-03-15')).toEqual([day])
    expect(eventsInMonth([fair, day, ev('2026-02-27')], '2026-03')).toEqual([fair, day])
    expect(eventsInMonth([fair], '2026-04')).toEqual([fair])
  })
})

describe('event form schema', () => {
  const valid = { ...emptyEvent('2026-03-10'), title: 'Sports Day' }

  it('needs times unless all day, and an end after the start on one day', () => {
    expect(eventSchema.safeParse(valid).success).toBe(true)
    const timed = { ...valid, all_day: false }
    expect(eventSchema.safeParse(timed).error?.issues.map((i) => i.path[0])).toEqual(['start_time', 'end_time'])
    const backwards = { ...timed, start_time: '10:00', end_time: '09:00' }
    expect(eventSchema.safeParse(backwards).error?.issues[0]?.message).toBe('events.validation.endTime')
    // across two days the end time may be earlier
    expect(eventSchema.safeParse({ ...backwards, end_date: '2026-03-11' }).success).toBe(true)
    expect(eventSchema.safeParse({ ...valid, end_date: '2026-03-09' }).error?.issues[0]?.message).toBe(
      'events.validation.endDate',
    )
  })

  it('sends no times for an all-day event and null for no end date', () => {
    const body = toEventInput({ ...valid, start_time: '09:00', end_time: '10:00' })
    expect(body).toMatchObject({ start_time: '', end_time: '', end_date: null, start_date: '2026-03-10' })
  })
})
