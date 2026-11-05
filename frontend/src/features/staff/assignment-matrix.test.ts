import { describe, expect, it } from 'vitest'

import type { TeacherAssignment } from './api'
import { cellValue, countEdits, isEdited, savedMap, sectionBody, setCell, type Edits } from './assignment-matrix'

const a = (section_id: string, subject_id: string, staff_id: string): TeacherAssignment => ({
  id: `${section_id}-${subject_id}`,
  staff_id,
  staff_name: staff_id,
  academic_year_id: 'y',
  class_id: 'c',
  class_name: 'Class 6',
  section_id,
  section_name: section_id,
  subject_id,
  subject_code: subject_id,
  subject_name: subject_id,
})

const saved = savedMap([a('A', 'bangla', 'karim'), a('A', 'math', 'karim'), a('B', 'bangla', 'farhana')])

describe('assignment matrix', () => {
  it('reads saved values, with edits on top', () => {
    expect(cellValue(saved, {}, 'A', 'math')).toBe('karim')
    expect(cellValue(saved, {}, 'B', 'math')).toBe('')
    expect(cellValue(saved, { A: { math: '' } }, 'A', 'math')).toBe('')
    expect(cellValue(saved, { B: { math: 'karim' } }, 'B', 'math')).toBe('karim')
  })

  it('drops an edit that goes back to the saved value', () => {
    let e: Edits = {}
    e = setCell(e, saved, 'A', 'math', 'farhana')
    e = setCell(e, saved, 'B', 'english', 'karim')
    expect(e).toEqual({ A: { math: 'farhana' }, B: { english: 'karim' } })
    expect(countEdits(e)).toBe(2)
    expect(isEdited(e, 'A', 'math')).toBe(true)

    e = setCell(e, saved, 'A', 'math', 'karim')
    expect(e).toEqual({ B: { english: 'karim' } })
    e = setCell(e, saved, 'B', 'english', '')
    expect(e).toEqual({})
    expect(countEdits(e)).toBe(0)
  })

  it('sends every subject of the section, so unchanged ones keep their teacher', () => {
    const e = setCell({}, saved, 'A', 'math', '')
    expect(sectionBody(['bangla', 'english', 'math'], saved, e, 'A')).toEqual({
      items: [
        { subject_id: 'bangla', staff_id: 'karim' },
        { subject_id: 'english', staff_id: null },
        { subject_id: 'math', staff_id: null },
      ],
    })
    expect(sectionBody(['bangla'], saved, {}, 'B', 'y-2027')).toEqual({
      academic_year_id: 'y-2027',
      items: [{ subject_id: 'bangla', staff_id: 'farhana' }],
    })
  })
})
