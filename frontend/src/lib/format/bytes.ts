import { localizeDigits } from './numerals'

/** 1536 -> "1.5 KB", 2_400_000 -> "2.3 MB" (digits in the UI language). */
export function formatBytes(bytes: number, lang: string): string {
  const units = ['B', 'KB', 'MB', 'GB']
  let v = bytes
  let u = 0
  while (v >= 1024 && u < units.length - 1) {
    v /= 1024
    u++
  }
  const text = u === 0 ? String(v) : v.toFixed(v < 10 ? 1 : 0).replace(/\.0$/, '')
  return `${localizeDigits(text, lang)} ${units[u]}`
}
