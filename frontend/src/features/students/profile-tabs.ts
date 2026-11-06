/** Tabs of the student profile, in order (?tab= in the URL). */
export const PROFILE_TABS = [
  'overview',
  'guardians',
  'enrollments',
  'documents',
  'attendance',
  'results',
  'fees',
] as const
export type ProfileTab = (typeof PROFILE_TABS)[number]

/** Tabs that need a permission besides students:read (hidden without it). */
export const TAB_PERMISSION: Partial<Record<ProfileTab, string>> = {
  attendance: 'attendance:read',
  results: 'exams:read',
  fees: 'fees:read',
}
