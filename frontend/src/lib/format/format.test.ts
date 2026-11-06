import { describe, expect, it } from 'vitest'

import { formatDate, formatDateTime, formatMonth, fromDhakaInput, toDhakaInput, todayInDhaka } from './dates'
import { formatTaka, parseTaka, takaInput } from './money'
import { fromBanglaDigits, localizeDigits, toBanglaDigits } from './numerals'
import { formatPercent } from './percent'

describe('formatTaka', () => {
  it.each([
    [123456750, 'en', '৳12,34,567.50'],
    [123456750, 'bn', '৳১২,৩৪,৫৬৭.৫০'],
    [0, 'en', '৳0.00'],
    [5, 'en', '৳0.05'],
    [100, 'en', '৳1.00'],
    [-250050, 'en', '-৳2,500.50'],
    [1_00_00_000_00, 'en', '৳1,00,00,000.00'], // one crore taka
  ])('%i poisha in %s -> %s', (poisha, lang, want) => {
    expect(formatTaka(poisha, lang)).toBe(want)
  })

  it('can drop the symbol and empty decimals', () => {
    expect(formatTaka(100000, 'en', { symbol: false, alwaysDecimals: false })).toBe('1,000')
    expect(formatTaka(100050, 'en', { alwaysDecimals: false })).toBe('৳1,000.50')
  })

  it('rejects non-integer amounts (money is integer poisha)', () => {
    expect(() => formatTaka(10.5, 'en')).toThrow(RangeError)
    expect(() => formatTaka(Number.NaN, 'en')).toThrow(RangeError)
  })
})

describe('parseTaka / takaInput', () => {
  it('reads typed taka as integer poisha, without floats', () => {
    expect(parseTaka('1500')).toBe(150000)
    expect(parseTaka('1,500.5')).toBe(150050)
    expect(parseTaka(' ৳১২০০.০৫ ')).toBe(120005)
    expect(parseTaka('0.29')).toBe(29) // 0.29 * 100 would be 28.999… as a float
    expect(parseTaka('0')).toBe(0)
    for (const bad of ['', '-5', '1.234', 'abc', '1.']) expect(parseTaka(bad)).toBeNull()
  })

  it('writes poisha back as an editable amount', () => {
    expect(takaInput(150000)).toBe('1500')
    expect(takaInput(120050)).toBe('1200.50')
    expect(takaInput(5)).toBe('0.05')
  })
})

describe('Bangla numerals', () => {
  it('maps every digit and leaves the rest', () => {
    expect(toBanglaDigits('0123456789')).toBe('০১২৩৪৫৬৭৮৯')
    expect(toBanglaDigits('Roll 12, 2026-03')).toBe('Roll ১২, ২০২৬-০৩')
    expect(fromBanglaDigits('৮৫')).toBe('85')
    expect(fromBanglaDigits('০১২৩৪৫৬৭৮৯ and 12')).toBe('0123456789 and 12')
    expect(localizeDigits(42, 'en')).toBe('42')
    expect(localizeDigits(42, 'bn')).toBe('৪২')
  })
})

describe('Dhaka datetime inputs', () => {
  it('reads a datetime-local value as Dhaka time and writes it back', () => {
    expect(fromDhakaInput('2026-03-20T09:00')).toBe('2026-03-20T09:00:00+06:00')
    expect(fromDhakaInput('')).toBeNull()
    expect(toDhakaInput('2026-03-20T03:00:00Z')).toBe('2026-03-20T09:00')
    expect(toDhakaInput('2026-03-19T20:30:00Z')).toBe('2026-03-20T02:30') // the next day in Dhaka
    expect(toDhakaInput(null)).toBe('')
  })
})

describe('dates (Asia/Dhaka)', () => {
  it('shows calendar dates as-is, whatever the browser timezone', () => {
    expect(formatDate('2026-03-15', 'en')).toBe('15 Mar 2026')
    expect(formatDate('2026-03-01', 'en')).toBe('1 Mar 2026')
  })

  it('shows instants in Dhaka time (+06:00)', () => {
    // 19:30 UTC on the 14th is 01:30 on the 15th in Dhaka.
    expect(formatDate('2026-03-14T19:30:00Z', 'en')).toBe('15 Mar 2026')
    expect(formatDateTime('2026-03-14T19:30:00Z', 'en')).toBe('15 Mar 2026, 1:30 AM')
  })

  it('uses Bangla month names and digits in bn', () => {
    expect(formatDate('2026-03-15', 'bn')).toBe('১৫ মার্চ ২০২৬')
    expect(formatMonth('2026-03', 'bn')).toBe('মার্চ ২০২৬')
    expect(formatMonth('2026-03', 'en')).toBe('March 2026')
  })

  it("knows today's date in Dhaka", () => {
    expect(todayInDhaka(new Date('2026-03-14T17:59:00Z'))).toBe('2026-03-14')
    expect(todayInDhaka(new Date('2026-03-14T18:00:00Z'))).toBe('2026-03-15')
  })
})

describe('formatPercent', () => {
  it.each([
    [66.67, 'en', '66.67%'],
    [95, 'bn', '৯৫%'],
    [0, 'en', '0%'],
    [null, 'en', '—'],
  ] as const)('%s in %s -> %s', (value, lang, out) => {
    expect(formatPercent(value, lang)).toBe(out)
  })
})
