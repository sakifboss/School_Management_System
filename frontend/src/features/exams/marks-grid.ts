import { fromBanglaDigits } from '@/lib/format/numerals'

import type { ExamSubject, MarksRow, MarksRowInput } from './api'

/** The parts a mark can have, in column order. */
export const PARTS = ['cq', 'mcq', 'practical'] as const
export type Part = (typeof PARTS)[number]

/** One student's unsaved edits: raw cell text per part, and the absent box. */
export type RowDraft = Partial<Record<Part, string>> & { is_absent?: boolean }
export type Drafts = Record<string, RowDraft>

export const full = (s: ExamSubject, p: Part) => s[`${p}_full_marks`]
export const pass = (s: ExamSubject, p: Part) => s[`${p}_pass_marks`]

/** The parts this subject has (full marks above 0): its columns. */
export function partsOf(s: ExamSubject): Part[] {
  return PARTS.filter((p) => full(s, p) > 0)
}

const saved = (row: MarksRow, p: Part) => (row[p] === null ? '' : String(row[p]))

/** What a cell shows: the edit, else the saved mark. */
export function cellText(row: MarksRow, d: RowDraft | undefined, p: Part): string {
  return d?.[p] ?? saved(row, p)
}

export function absentOf(row: MarksRow, d: RowDraft | undefined): boolean {
  return d?.is_absent ?? row.is_absent
}

/** A cell's problem as an i18n key, or null. Empty is fine (not entered yet). */
export function cellError(text: string, max: number): { key: string; max?: number } | null {
  const v = text.trim()
  if (v === '') return null
  if (!/^\d+$/.test(v)) return { key: 'validation.wholeNumber' }
  if (Number(v) > max) return { key: 'exams.marks.overFull', max }
  return null
}

/** A valid mark below the part's pass marks (shown red; the API decides pass / fail). */
export function belowPass(text: string, passMarks: number): boolean {
  const v = text.trim()
  return /^\d+$/.test(v) && Number(v) < passMarks
}

/** Edits one cell (Bangla digits become ASCII); an edit equal to the saved value is dropped. */
export function setCell(drafts: Drafts, row: MarksRow, p: Part, raw: string): Drafts {
  const text = fromBanglaDigits(raw)
  const d = { ...drafts[row.enrollment_id] }
  if (text.trim() === saved(row, p)) delete d[p]
  else d[p] = text
  return withRow(drafts, row.enrollment_id, d)
}

export function setAbsent(drafts: Drafts, row: MarksRow, absent: boolean): Drafts {
  const d = { ...drafts[row.enrollment_id] }
  if (absent === row.is_absent) delete d.is_absent
  else d.is_absent = absent
  return withRow(drafts, row.enrollment_id, d)
}

function withRow(drafts: Drafts, id: string, d: RowDraft): Drafts {
  const next = { ...drafts }
  if (Object.keys(d).length === 0) delete next[id]
  else next[id] = d
  return next
}

/** True when the row's edits differ from what is saved. */
export function isDirty(row: MarksRow, d: RowDraft | undefined, s: ExamSubject): boolean {
  if (!d) return false
  if (absentOf(row, d) !== row.is_absent) return true
  // An absent row sends no marks, so typed marks don't count.
  if (absentOf(row, d)) return false
  return partsOf(s).some((p) => cellText(row, d, p).trim() !== saved(row, p))
}

/** True when every cell of the row can be sent. */
export function isValid(row: MarksRow, d: RowDraft | undefined, s: ExamSubject): boolean {
  return absentOf(row, d) || partsOf(s).every((p) => !cellError(cellText(row, d, p), full(s, p)))
}

/** The PUT body row. Absent sends no marks; parts the subject lacks are always null. */
export function toRowInput(row: MarksRow, d: RowDraft | undefined, s: ExamSubject): MarksRowInput {
  const absent = absentOf(row, d)
  const value = (p: Part) => {
    if (absent || full(s, p) === 0) return null
    const v = cellText(row, d, p).trim()
    return v === '' ? null : Number(v)
  }
  return {
    enrollment_id: row.enrollment_id,
    cq: value('cq'),
    mcq: value('mcq'),
    practical: value('practical'),
    is_absent: absent,
  }
}

/** Field errors of a one-row save ("rows.0.cq") by part. */
export function rowFieldErrors(fields: Record<string, string>): Partial<Record<Part, string>> {
  const out: Partial<Record<Part, string>> = {}
  for (const p of PARTS) {
    const m = fields[`rows.0.${p}`]
    if (m) out[p] = m
  }
  return out
}
