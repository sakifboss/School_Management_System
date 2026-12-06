import { describe, expect, it } from 'vitest'

import { marksLeft, subjectNames, todayClasses } from './teacher'

const e = (id: string, start: string) =>
  ({ id, start_time: start }) as Parameters<typeof todayClasses>[0]['today_classes'][number]

describe('todayClasses', () => {
  const rows = [e('a', '08:00'), e('b', '09:00'), e('c', '10:00')]

  it('marks the next class and the ones before it as done', () => {
    const out = todayClasses({
      date: '2026-03-10',
      today_classes: rows,
      next_class: { date: '2026-03-10', entry: rows[1]! },
    })
    expect(out.map((r) => [r.id, r.next, r.done])).toEqual([
      ['a', false, true],
      ['b', true, false],
      ['c', false, false],
    ])
  })

  it('all done when the next class is on a later day; none when there is no next class', () => {
    const later = todayClasses({
      date: '2026-03-10',
      today_classes: rows,
      next_class: { date: '2026-03-11', entry: rows[0]! },
    })
    expect(later.every((r) => r.done && !r.next)).toBe(true)
    const none = todayClasses({ date: '2026-03-10', today_classes: rows, next_class: null })
    expect(none.some((r) => r.done || r.next)).toBe(false)
  })
})

describe('marksLeft / subjectNames', () => {
  it('adds up what is still to enter (never negative)', () => {
    const r = (expected: number, entered: number) => ({ expected, entered }) as Parameters<typeof marksLeft>[0][number]
    expect(marksLeft([r(30, 12), r(25, 25), r(10, 11)])).toBe(18)
    expect(marksLeft([])).toBe(0)
  })

  it('lists each subject once', () => {
    const s = (subject_name: string) => ({ subject_name }) as Parameters<typeof subjectNames>[0][number]
    expect(subjectNames([s('Mathematics'), s('English'), s('Mathematics')])).toEqual(['Mathematics', 'English'])
  })
})
