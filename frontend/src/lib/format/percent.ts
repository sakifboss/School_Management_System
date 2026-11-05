import { localizeDigits } from './numerals'

/**
 * A percentage the API calculated (e.g. attendance 66.67): shown as it
 * came, with the UI language's digits. null ("nothing to measure") -> "—".
 */
export function formatPercent(value: number | null | undefined, lang: string): string {
  if (value === null || value === undefined) return '—'
  return `${localizeDigits(String(value), lang)}%`
}
