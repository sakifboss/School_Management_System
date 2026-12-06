import type { TeacherDashboard } from './api'

export type TodayClass = TeacherDashboard['today_classes'][number] & {
  /** The class the API picked as next (only when it is today). */
  next: boolean
  /** Already over: before today's next class, or every class when the next one is on a later day. */
  done: boolean
}

/**
 * Today's routine with the API's "next class" marked. Times come from the
 * API ("08:45"), so plain string comparison orders them.
 */
export function todayClasses(d: Pick<TeacherDashboard, 'date' | 'today_classes' | 'next_class'>): TodayClass[] {
  const next = d.next_class
  const nextToday = next?.date === d.date ? next.entry : undefined
  return d.today_classes.map((e) => ({
    ...e,
    next: nextToday?.id === e.id,
    done: nextToday ? e.start_time < nextToday.start_time : !!next && next.date > d.date,
  }))
}

/** Marks still to enter across every pending exam subject. */
export function marksLeft(rows: TeacherDashboard['pending_marks']): number {
  return rows.reduce((sum, r) => sum + Math.max(0, r.expected - r.entered), 0)
}

/** Unique subject names the teacher teaches, in the API's order ("Mathematics, Physics"). */
export function subjectNames(rows: TeacherDashboard['subjects']): string[] {
  return [...new Set(rows.map((s) => s.subject_name))]
}
