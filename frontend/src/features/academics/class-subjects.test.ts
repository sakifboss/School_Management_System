import { describe, expect, it } from 'vitest'

import type { ClassSubject, Subject } from './api'
import { buildClassSubjects, cellState, countEdits, setCell, type Edits } from './class-subjects'

const subject = (id: string, code: string): Subject => ({
  id,
  code,
  name: id,
  name_bn: '',
  cq_full_marks: 100,
  cq_pass_marks: 33,
  mcq_full_marks: 0,
  mcq_pass_marks: 0,
  practical_full_marks: 0,
  practical_pass_marks: 0,
  total_full_marks: 100,
  created_at: '',
  updated_at: '',
})
const row = (s: Subject, is_optional = false, display_order = 0): ClassSubject => ({
  ...s,
  subject_id: s.id,
  is_optional,
  display_order,
})

const bangla = subject('bangla', '101')
const english = subject('english', '107')
const math = subject('math', '109')
const hmath = subject('hmath', '126')
const all = [hmath, math, english, bangla] // any order: the code decides

describe('class-subject matrix logic', () => {
  // Class 9 has Math first, then Bangla (custom order), Higher Math optional.
  const server = [row(math, false, 0), row(bangla, false, 1), row(hmath, true, 2)]

  it('shows server state unless edited', () => {
    expect(cellState(server, {}, 'c9', 'math')).toBe('on')
    expect(cellState(server, {}, 'c9', 'hmath')).toBe('optional')
    expect(cellState(server, {}, 'c9', 'english')).toBe('off')
    expect(cellState(server, { c9: { english: 'on' } }, 'c9', 'english')).toBe('on')
  })

  it('an edit back to the server value is dropped, so nothing is "dirty"', () => {
    let edits: Edits = {}
    edits = setCell(edits, server, 'c9', 'english', 'on')
    expect(countEdits(edits)).toBe(1)
    edits = setCell(edits, server, 'c9', 'english', 'off')
    expect(edits).toEqual({})
  })

  it('keeps the existing order, appends new subjects by code, drops unticked ones', () => {
    const body = buildClassSubjects(server, { english: 'on', bangla: 'off', math: 'optional' }, all)
    expect(body.subjects).toEqual([
      { subject_id: 'math', is_optional: true },
      { subject_id: 'hmath', is_optional: true },
      { subject_id: 'english', is_optional: false },
    ])
  })

  it('builds a list for a class that had nothing', () => {
    const body = buildClassSubjects(undefined, { math: 'on', bangla: 'on', english: 'off' }, all)
    expect(body.subjects.map((s) => s.subject_id)).toEqual(['bangla', 'math'])
  })
})
