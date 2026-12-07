import { http, HttpResponse } from 'msw'

import type { components } from '@/lib/api/schema'

import { apiUrl, server } from './msw'
import { apiError } from './render-app'

type Contact = components['schemas']['EmergencyContact']
type Body = components['schemas']['EmergencyContactRequest']

export const EMERGENCY_READER = ['emergency:read']
export const EMERGENCY_MANAGER = ['emergency:read', 'emergency:write']

export const NATIONAL: components['schemas']['NationalEmergencyContact'][] = [
  {
    name: 'National Emergency Service (police, fire, ambulance)',
    name_bn: 'জাতীয় জরুরি সেবা (পুলিশ, ফায়ার সার্ভিস, অ্যাম্বুলেন্স)',
    phone: '999',
    category: 'emergency',
    notes: 'Free, 24 hours',
  },
  { name: 'Child Helpline', name_bn: 'চাইল্ড হেল্পলাইন', phone: '1098', category: 'helpline', notes: 'Free, 24 hours' },
  {
    name: 'Helpline for violence against women and children',
    name_bn: 'নারী ও শিশু নির্যাতন প্রতিরোধ হেল্পলাইন',
    phone: '109',
    category: 'helpline',
    notes: 'Free, 24 hours',
  },
]

let seq = 9700
const id = () => `01928000-0000-7000-8000-${String(++seq).padStart(12, '0')}`

/**
 * In-memory emergency contacts API (same shapes and error codes as
 * openapi.yaml). Writes are recorded in `calls`; `db.max` caps the list.
 */
export function fakeEmergencyApi() {
  const db = { school: [] as Contact[], calls: [] as string[], max: 50 }

  const renumber = () => db.school.forEach((c, i) => (c.sort_order = i))
  function add(b: Partial<Body> & { name: string; phone: string }): Contact {
    const c: Contact = {
      id: id(),
      name: b.name,
      name_bn: b.name_bn ?? '',
      phone: b.phone,
      category: b.category ?? 'other',
      notes: b.notes ?? '',
      sort_order: db.school.length,
      created_at: '2026-03-01T04:00:00Z',
      updated_at: '2026-03-01T04:00:00Z',
    }
    db.school.push(c)
    return c
  }
  const invalid = (b: Partial<Body>) => {
    const d: Record<string, string> = {}
    if (!b.name?.trim()) d.name = 'is required (at most 100 characters)'
    if (!b.phone || !/^\+?[0-9][0-9 -]*[0-9]$/.test(b.phone)) d.phone = 'must be a phone number'
    return Object.keys(d).length ? apiError(422, 'validation_failed', d) : null
  }

  server.use(
    http.get(apiUrl('/api/v1/emergency-contacts'), () => HttpResponse.json({ national: NATIONAL, school: db.school })),
    http.post(apiUrl('/api/v1/emergency-contacts'), async ({ request }) => {
      const b = (await request.json()) as Body
      db.calls.push(`POST ${JSON.stringify(b)}`)
      const bad = invalid(b)
      if (bad) return bad
      if (db.school.length >= db.max) return apiError(409, 'too_many_contacts')
      return HttpResponse.json(add(b), { status: 201 })
    }),
    http.put(apiUrl('/api/v1/emergency-contacts/order'), async ({ request }) => {
      const { ids } = (await request.json()) as { ids: string[] }
      db.calls.push(`ORDER ${ids.join(',')}`)
      if (ids.length !== db.school.length || ids.some((i) => !db.school.find((c) => c.id === i)))
        return apiError(422, 'validation_failed', { ids: 'must list each contact exactly once' })
      db.school = ids.map((i) => db.school.find((c) => c.id === i)!)
      renumber()
      return HttpResponse.json({ data: db.school })
    }),
    http.put(apiUrl('/api/v1/emergency-contacts/:id'), async ({ request, params }) => {
      const b = (await request.json()) as Body
      db.calls.push(`PUT ${params.id as string} ${JSON.stringify(b)}`)
      const c = db.school.find((x) => x.id === params.id)
      if (!c) return apiError(404, 'contact_not_found')
      const bad = invalid(b)
      if (bad) return bad
      Object.assign(c, { ...b, name_bn: b.name_bn ?? '', notes: b.notes ?? '', category: b.category ?? 'other' })
      return HttpResponse.json(c)
    }),
    http.delete(apiUrl('/api/v1/emergency-contacts/:id'), ({ params }) => {
      db.calls.push(`DELETE ${params.id as string}`)
      const i = db.school.findIndex((x) => x.id === params.id)
      if (i < 0) return apiError(404, 'contact_not_found')
      db.school.splice(i, 1)
      renumber()
      return new HttpResponse(null, { status: 204 })
    }),
  )
  return { db, add }
}
