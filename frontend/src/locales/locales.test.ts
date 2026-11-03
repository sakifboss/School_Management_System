import { describe, expect, it } from 'vitest'

import bn from './bn.json'
import en from './en.json'

function keys(obj: object, prefix = ''): string[] {
  return Object.entries(obj).flatMap(([k, v]) =>
    typeof v === 'object' && v !== null ? keys(v, `${prefix}${k}.`) : [`${prefix}${k}`],
  )
}

function placeholders(obj: object): Record<string, string[]> {
  const out: Record<string, string[]> = {}
  const walk = (o: object, prefix: string) => {
    for (const [k, v] of Object.entries(o)) {
      if (typeof v === 'object' && v !== null) walk(v, `${prefix}${k}.`)
      else out[`${prefix}${k}`] = [...String(v).matchAll(/{{(\w+)}}/g)].map((m) => m[1] ?? '').sort()
    }
  }
  walk(obj, '')
  return out
}

describe('locales', () => {
  it('bn and en have exactly the same keys', () => {
    expect(keys(bn).sort()).toEqual(keys(en).sort())
  })

  it('bn and en use the same {{placeholders}}', () => {
    expect(placeholders(bn)).toEqual(placeholders(en))
  })

  it('has no empty strings', () => {
    for (const k of [...keys(bn), ...keys(en)]) expect(k).toBeTruthy()
    const values = (o: object): string[] =>
      Object.values(o).flatMap((v) => (typeof v === 'object' && v !== null ? values(v) : [String(v)]))
    expect([...values(bn), ...values(en)].filter((v) => v.trim() === '')).toEqual([])
  })
})
