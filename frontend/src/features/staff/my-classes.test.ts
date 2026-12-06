import { describe, expect, it } from 'vitest'

import { groupMyClasses } from './my-classes'

const a = (section: string, cls: string, code: string, name: string) => ({
  id: `${section}-${code}`,
  staff_id: 's',
  staff_name: 'Karim',
  academic_year_id: 'y',
  class_id: `c-${cls}`,
  class_name: cls,
  section_id: section,
  section_name: section.slice(-1),
  subject_id: `sub-${code}`,
  subject_code: code,
  subject_name: name,
})

describe('groupMyClasses', () => {
  it('one entry per section; class-teacher sections first, then by class (numeric) and section', () => {
    const out = groupMyClasses({
      assignments: [
        a('10A', 'Class 10', '109', 'Mathematics'),
        a('6B', 'Class 6', '109', 'Mathematics'),
        a('6B', 'Class 6', '101', 'Bangla'),
        a('9A', 'Class 9', '109', 'Mathematics'),
      ],
      class_teacher_of: [
        {
          id: 'ct',
          staff_id: 's',
          staff_name: 'Karim',
          academic_year_id: 'y',
          class_id: 'c-Class 9',
          class_name: 'Class 9',
          section_id: '9A',
          section_name: 'A',
        },
      ],
    })
    expect(out.map((c) => `${c.className} ${c.sectionName}`)).toEqual(['Class 9 A', 'Class 6 B', 'Class 10 A'])
    expect(out[0]!.classTeacher).toBe(true)
    expect(out[1]!.subjects.map((s) => s.code)).toEqual(['101', '109'])
  })

  it('a class-teacher section without subjects still appears', () => {
    const out = groupMyClasses({
      assignments: [],
      class_teacher_of: [
        {
          id: 'ct',
          staff_id: 's',
          staff_name: 'K',
          academic_year_id: 'y',
          class_id: 'c',
          class_name: 'Class 6',
          section_id: '6A',
          section_name: 'A',
        },
      ],
    })
    expect(out).toEqual([
      { sectionId: '6A', classId: 'c', className: 'Class 6', sectionName: 'A', classTeacher: true, subjects: [] },
    ])
  })
})
