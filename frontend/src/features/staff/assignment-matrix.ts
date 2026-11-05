import type { SectionAssignmentsInput, TeacherAssignment } from './api'

/**
 * The teacher assignment matrix of one class: subjects (rows) × sections
 * (columns), each cell holding a staff id or "" for "not assigned".
 *
 * Saved values come from the API (Query); only the user's unsaved changes
 * live in `Edits`, keyed by section then subject. A change back to the saved
 * value is dropped, so "dirty" always means "differs from the server".
 */
export type Edits = Record<string, Record<string, string>>

/** Saved staff id per "sectionId:subjectId". */
export type Saved = Map<string, TeacherAssignment>

const key = (sectionId: string, subjectId: string) => `${sectionId}:${subjectId}`

export function savedMap(assignments: readonly TeacherAssignment[] | undefined): Saved {
  return new Map((assignments ?? []).map((a) => [key(a.section_id, a.subject_id), a]))
}

export function savedValue(saved: Saved, sectionId: string, subjectId: string): string {
  return saved.get(key(sectionId, subjectId))?.staff_id ?? ''
}

export function cellValue(saved: Saved, edits: Edits, sectionId: string, subjectId: string): string {
  return edits[sectionId]?.[subjectId] ?? savedValue(saved, sectionId, subjectId)
}

export function isEdited(edits: Edits, sectionId: string, subjectId: string): boolean {
  return edits[sectionId]?.[subjectId] !== undefined
}

export function setCell(edits: Edits, saved: Saved, sectionId: string, subjectId: string, staffId: string): Edits {
  const section = { ...edits[sectionId] }
  if (savedValue(saved, sectionId, subjectId) === staffId) delete section[subjectId]
  else section[subjectId] = staffId
  const next = { ...edits }
  if (Object.keys(section).length === 0) delete next[sectionId]
  else next[sectionId] = section
  return next
}

export function countEdits(edits: Edits): number {
  return Object.values(edits).reduce((n, s) => n + Object.keys(s).length, 0)
}

/**
 * The PUT body for one section: every subject of the class with its teacher
 * after the edits (null = not assigned). The API replaces the whole section,
 * so unchanged subjects must be sent too or they would lose their teacher.
 */
export function sectionBody(
  subjectIds: readonly string[],
  saved: Saved,
  edits: Edits,
  sectionId: string,
  yearId?: string,
): SectionAssignmentsInput {
  return {
    ...(yearId ? { academic_year_id: yearId } : {}),
    items: subjectIds.map((subject_id) => ({
      subject_id,
      staff_id: cellValue(saved, edits, sectionId, subject_id) || null,
    })),
  }
}
