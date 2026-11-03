import type { ClassSubject, ClassSubjectsInput, Subject } from './api'

/** One cell of the class-subject matrix. */
export type CellState = 'off' | 'on' | 'optional'

/** Unsaved edits: classId -> subjectId -> new state. Server data is never copied here. */
export type Edits = Record<string, Record<string, CellState>>

export function serverState(list: ClassSubject[] | undefined, subjectId: string): CellState {
  const row = list?.find((s) => s.subject_id === subjectId)
  return !row ? 'off' : row.is_optional ? 'optional' : 'on'
}

/** What a cell shows: the edit if there is one, else what the server has. */
export function cellState(
  list: ClassSubject[] | undefined,
  edits: Edits,
  classId: string,
  subjectId: string,
): CellState {
  return edits[classId]?.[subjectId] ?? serverState(list, subjectId)
}

/** Records an edit, dropping it again when it matches the server (so "dirty" stays honest). */
export function setCell(
  edits: Edits,
  list: ClassSubject[] | undefined,
  classId: string,
  subjectId: string,
  next: CellState,
): Edits {
  const forClass = { ...edits[classId] }
  if (next === serverState(list, subjectId)) delete forClass[subjectId]
  else forClass[subjectId] = next
  const out = { ...edits }
  if (Object.keys(forClass).length === 0) delete out[classId]
  else out[classId] = forClass
  return out
}

/**
 * The full list to PUT for one class (the API replaces the whole list and
 * uses the array order as the display order): subjects the class already
 * has keep their order, newly ticked ones are added after them in subject
 * code order, unticked ones are dropped.
 */
export function buildClassSubjects(
  list: ClassSubject[] | undefined,
  edits: Record<string, CellState> | undefined,
  subjects: Subject[],
): ClassSubjectsInput {
  const e = edits ?? {}
  const kept = (list ?? [])
    .map((s) => ({ subject_id: s.subject_id, state: e[s.subject_id] ?? (s.is_optional ? 'optional' : 'on') }))
    .filter((s) => s.state !== 'off')
  const have = new Set((list ?? []).map((s) => s.subject_id))
  const added = [...subjects]
    .sort((a, b) => a.code.localeCompare(b.code))
    .filter((s) => !have.has(s.id) && (e[s.id] === 'on' || e[s.id] === 'optional'))
    .map((s) => ({ subject_id: s.id, state: e[s.id]! }))
  return {
    subjects: [...kept, ...added].map((s) => ({ subject_id: s.subject_id, is_optional: s.state === 'optional' })),
  }
}

/** Number of changed cells across all classes. */
export function countEdits(edits: Edits): number {
  return Object.values(edits).reduce((n, cls) => n + Object.keys(cls).length, 0)
}
