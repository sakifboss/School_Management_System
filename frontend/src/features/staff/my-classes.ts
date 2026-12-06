import type { StaffProfile } from './api'

export type MyClass = {
  sectionId: string
  classId: string
  className: string
  sectionName: string
  classTeacher: boolean
  subjects: { id: string; code: string; name: string }[]
}

/**
 * One entry per section the teacher has duties in this year: class-teacher
 * sections first, then by class and section name; subjects by code.
 */
export function groupMyClasses(p: Pick<StaffProfile, 'assignments' | 'class_teacher_of'>): MyClass[] {
  const out = new Map<string, MyClass>()
  const get = (sectionId: string, classId: string, className: string, sectionName: string) => {
    let c = out.get(sectionId)
    if (!c) {
      c = { sectionId, classId, className, sectionName, classTeacher: false, subjects: [] }
      out.set(sectionId, c)
    }
    return c
  }
  for (const ct of p.class_teacher_of)
    get(ct.section_id, ct.class_id, ct.class_name, ct.section_name).classTeacher = true
  for (const a of p.assignments)
    get(a.section_id, a.class_id, a.class_name, a.section_name).subjects.push({
      id: a.subject_id,
      code: a.subject_code,
      name: a.subject_name,
    })
  const byName = (a: MyClass, b: MyClass) =>
    a.className.localeCompare(b.className, undefined, { numeric: true }) || a.sectionName.localeCompare(b.sectionName)
  return [...out.values()]
    .map((c) => ({ ...c, subjects: c.subjects.sort((x, y) => x.code.localeCompare(y.code)) }))
    .sort((a, b) => Number(b.classTeacher) - Number(a.classTeacher) || byName(a, b))
}
