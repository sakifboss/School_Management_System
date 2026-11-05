const BANGLA_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'] as const

/** "2026-03" -> "২০২৬-০৩". Leaves every non-digit character as it is. */
export function toBanglaDigits(value: string | number): string {
  return String(value).replace(/[0-9]/g, (d) => BANGLA_DIGITS[Number(d)] ?? d)
}

/** Digits for the UI language: Bangla numerals in bn, unchanged in en. */
export function localizeDigits(value: string | number, lang: string): string {
  return lang === 'bn' ? toBanglaDigits(value) : String(value)
}

/** "৮৫" -> "85": typed Bangla numerals (a Bangla keyboard) as ASCII digits for number inputs. */
export function fromBanglaDigits(value: string): string {
  return value.replace(/[০-৯]/g, (d) => String(BANGLA_DIGITS.indexOf(d as (typeof BANGLA_DIGITS)[number])))
}
