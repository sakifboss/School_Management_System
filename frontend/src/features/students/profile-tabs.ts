/** Tabs of the student profile, in order (?tab= in the URL). */
export const PROFILE_TABS = ['overview'] as const
export type ProfileTab = (typeof PROFILE_TABS)[number]
