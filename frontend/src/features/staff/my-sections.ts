import { queryOptions, useQuery } from '@tanstack/react-query'

import { classesQuery } from '@/features/academics/api'
import { useMe } from '@/features/auth/api'
import { api } from '@/lib/api/client'
import { isApiError, unwrap } from '@/lib/api/errors'
import { hasPermission } from '@/lib/auth/permissions'

import { staffKeys } from './api'

/** The signed-in user's own staff record and duties (any staff user; 404 not_staff otherwise). */
export const myStaffQuery = queryOptions({
  queryKey: [...staffKeys.all, 'me'] as const,
  queryFn: async () => {
    try {
      return unwrap(await api.GET('/api/v1/staff/me'))
    } catch (err) {
      // A login without a staff record simply has no classes.
      if (isApiError(err) && err.code === 'not_staff') return null
      throw err
    }
  },
  staleTime: 60_000,
})

export type SectionChoice = {
  sectionId: string
  classId: string
  label: string // "Class 6 · A"
  /** The user is this section's class teacher (a good default). */
  isClassTeacher: boolean
}

/**
 * Sections the user can pick for section work (attendance, marks):
 * with `sections:all` every section of every class; otherwise the sections
 * the user teaches or is class teacher of in the active year. The API
 * enforces the same rule; this only keeps the picker honest.
 */
export function useMySections() {
  const { data: me } = useMe()
  const all = hasPermission(me, 'sections:all')
  const classes = useQuery({ ...classesQuery, enabled: all })
  const mine = useQuery({ ...myStaffQuery, enabled: !all })

  if (all) {
    const choices: SectionChoice[] = (classes.data ?? []).flatMap((c) =>
      c.sections.map((s) => ({
        sectionId: s.id,
        classId: c.id,
        label: `${c.name} · ${s.name}`,
        isClassTeacher: false,
      })),
    )
    return { choices, isPending: classes.isPending, error: classes.error, refetch: classes.refetch }
  }

  const seen = new Map<string, SectionChoice>()
  for (const ct of mine.data?.class_teacher_of ?? [])
    seen.set(ct.section_id, {
      sectionId: ct.section_id,
      classId: ct.class_id,
      label: `${ct.class_name} · ${ct.section_name}`,
      isClassTeacher: true,
    })
  for (const a of mine.data?.assignments ?? [])
    if (!seen.has(a.section_id))
      seen.set(a.section_id, {
        sectionId: a.section_id,
        classId: a.class_id,
        label: `${a.class_name} · ${a.section_name}`,
        isClassTeacher: false,
      })
  const choices = [...seen.values()].sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }))
  return { choices, isPending: mine.isPending, error: mine.error, refetch: mine.refetch }
}

/** The section to open when none is chosen: the user's class-teacher section, else the first one. */
export function defaultSection(choices: readonly SectionChoice[]): string | undefined {
  return (choices.find((c) => c.isClassTeacher) ?? choices[0])?.sectionId
}
