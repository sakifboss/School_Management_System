import type { Status } from './register'

/** Colours per status (with text, so it never relies on colour alone). */
export const STATUS_STYLE: Record<Status, string> = {
  present: 'bg-emerald-100 text-emerald-900 border-emerald-300 dark:bg-emerald-500/15 dark:text-emerald-200',
  absent: 'bg-red-100 text-red-900 border-red-300 dark:bg-red-500/15 dark:text-red-200',
  late: 'bg-amber-100 text-amber-900 border-amber-300 dark:bg-amber-500/15 dark:text-amber-200',
  leave: 'bg-sky-100 text-sky-900 border-sky-300 dark:bg-sky-500/15 dark:text-sky-200',
}
