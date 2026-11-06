import { fromBanglaDigits, localizeDigits } from './numerals'

// Lakh/crore grouping: 12,34,567 (en-IN), ১২,৩৪,৫৬৭ via Bangla digits.
const groupInt = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0, useGrouping: true })

type Options = {
  /** Prefix with ৳ (default true). */
  symbol?: boolean
  /** Show .00 when there are no poisha (default true). */
  alwaysDecimals?: boolean
}

/**
 * Formats integer poisha as taka: 123456750 -> "৳12,34,567.50" (en) or
 * "৳১২,৩৪,৫৬৭.৫০" (bn). The taka and poisha parts are split with integer
 * arithmetic, so no float ever touches the amount (backend rule 6).
 */
export function formatTaka(
  poisha: number,
  lang: string,
  { symbol = true, alwaysDecimals = true }: Options = {},
): string {
  if (!Number.isSafeInteger(poisha)) throw new RangeError(`formatTaka: ${poisha} is not an integer poisha amount`)
  const negative = poisha < 0
  const abs = Math.abs(poisha)
  const taka = Math.trunc(abs / 100)
  const paisa = abs % 100
  let text = groupInt.format(taka)
  if (alwaysDecimals || paisa !== 0) text += '.' + String(paisa).padStart(2, '0')
  text = localizeDigits(text, lang)
  return (negative ? '-' : '') + (symbol ? '৳' : '') + text
}

/**
 * Reads a typed taka amount as integer poisha: "1,500" -> 150000,
 * "৳১২০০.৫" -> 120050. Commas, spaces, ৳ and Bangla digits are allowed; at
 * most 2 decimals. Returns null for anything else (empty, negative, "1.234").
 * Like formatTaka, it never uses floats.
 */
export function parseTaka(text: string): number | null {
  const v = fromBanglaDigits(text).replace(/[\s,৳]/g, '')
  const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(v)
  if (!m) return null
  const poisha = Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0'))
  return Number.isSafeInteger(poisha) ? poisha : null
}

/** Integer poisha as an editable taka string: 150000 -> "1500", 120050 -> "1200.50". */
export function takaInput(poisha: number): string {
  const taka = Math.trunc(poisha / 100)
  const paisa = poisha % 100
  return paisa === 0 ? String(taka) : `${taka}.${String(paisa).padStart(2, '0')}`
}
