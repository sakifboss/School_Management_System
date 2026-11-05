import { describe, expect, it } from 'vitest'

import type { ExamSubject, MarksRow } from './api'
import {
  belowPass,
  cellError,
  cellText,
  isDirty,
  isValid,
  partsOf,
  rowFieldErrors,
  setAbsent,
  setCell,
  toRowInput,
} from './marks-grid'

const math: ExamSubject = {
  id: 'es-1',
  subject_id: 's-1',
  code: '109',
  name: 'Mathematics',
  name_bn: 'গণিত',
  exam_date: null,
  is_optional: false,
  cq_full_marks: 70,
  cq_pass_marks: 23,
  mcq_full_marks: 30,
  mcq_pass_marks: 10,
  practical_full_marks: 0,
  practical_pass_marks: 0,
  total_full_marks: 100,
}

const row = (over: Partial<MarksRow> = {}): MarksRow => ({
  enrollment_id: 'e-1',
  student_code: '20260001',
  full_name: 'Rafiq Islam',
  full_name_bn: '',
  roll: 1,
  cq: null,
  mcq: null,
  practical: null,
  is_absent: false,
  entered: false,
  ...over,
})

describe('marks grid', () => {
  it('has a column per part with full marks', () => {
    expect(partsOf(math)).toEqual(['cq', 'mcq'])
    expect(partsOf({ ...math, practical_full_marks: 25 })).toEqual(['cq', 'mcq', 'practical'])
  })

  it('checks a cell against the full marks; empty is fine', () => {
    expect(cellError('', 70)).toBeNull()
    expect(cellError('70', 70)).toBeNull()
    expect(cellError('0', 70)).toBeNull()
    expect(cellError('71', 70)).toEqual({ key: 'exams.marks.overFull', max: 70 })
    expect(cellError('6.5', 70)).toEqual({ key: 'validation.wholeNumber' })
    expect(cellError('-1', 70)).toEqual({ key: 'validation.wholeNumber' })
    expect(cellError('ab', 70)).toEqual({ key: 'validation.wholeNumber' })
  })

  it('flags valid marks below the pass marks', () => {
    expect(belowPass('22', 23)).toBe(true)
    expect(belowPass('23', 23)).toBe(false)
    expect(belowPass('', 23)).toBe(false)
    expect(belowPass('x', 23)).toBe(false)
  })

  it('keeps only real edits, and reads Bangla digits', () => {
    const saved = row({ cq: 62, mcq: 28, entered: true })
    let d = setCell({}, saved, 'cq', '৫৫')
    expect(d['e-1']).toEqual({ cq: '55' })
    expect(cellText(saved, d['e-1'], 'cq')).toBe('55')
    expect(cellText(saved, d['e-1'], 'mcq')).toBe('28')
    expect(isDirty(saved, d['e-1'], math)).toBe(true)
    d = setCell(d, saved, 'cq', '62') // back to the saved value
    expect(d).toEqual({})
    expect(isDirty(saved, d['e-1'], math)).toBe(false)
  })

  it('an absent row is valid whatever was typed, and sends no marks', () => {
    const r = row()
    let d = setCell({}, r, 'cq', '99')
    expect(isValid(r, d['e-1'], math)).toBe(false)
    d = setAbsent(d, r, true)
    expect(isValid(r, d['e-1'], math)).toBe(true)
    expect(toRowInput(r, d['e-1'], math)).toEqual({
      enrollment_id: 'e-1',
      cq: null,
      mcq: null,
      practical: null,
      is_absent: true,
    })
    expect(setAbsent(d, r, false)['e-1']).toEqual({ cq: '99' })
  })

  it('sends numbers, null for empty and for parts the subject lacks', () => {
    const r = row({ practical: 5 })
    const d = setCell(setCell({}, r, 'cq', ' 62 '), r, 'mcq', '')
    expect(toRowInput(r, d['e-1'], math)).toEqual({
      enrollment_id: 'e-1',
      cq: 62,
      mcq: null,
      practical: null,
      is_absent: false,
    })
  })

  it('maps a one-row save error to its parts', () => {
    expect(rowFieldErrors({ 'rows.0.cq': 'must be between 0 and 70', 'rows.0.enrollment_id': 'x' })).toEqual({
      cq: 'must be between 0 and 70',
    })
  })
})
