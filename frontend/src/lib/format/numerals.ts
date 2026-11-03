const BANGLA_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'] as const

/** "2026-03" -> "২০২৬-০৩". Leaves every non-digit character as it is. */
export function toBanglaDigits(value: string | number): string {
  return String(value).replace(/[0-9]/g, (d) => BANGLA_DIGITS[Number(d)] ?? d)
}

/** Digits for the UI language: Bangla numerals in bn, unchanged in en. */
export function localizeDigits(value: string | number, lang: string): string {
  return lang === 'bn' ? toBanglaDigits(value) : String(value)
}
