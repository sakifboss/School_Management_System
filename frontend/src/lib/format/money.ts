import { localizeDigits } from './numerals'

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
