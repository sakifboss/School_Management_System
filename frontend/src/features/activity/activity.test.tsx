import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'

import { apiUrl, server } from '@/test/msw'
import { meBody, renderApp, sessionHandlers } from '@/test/render-app'

import { actionKey, amountOf, subjectOf } from './sentence'

const item = (over: { action: string; entity: string } & Record<string, unknown>) => ({
  id: crypto.randomUUID(),
  entity_id: null,
  actor: { id: '01928000-0000-7000-8000-0000000000a3', full_name: 'Nasrin Akter' },
  details: {},
  created_at: '2026-03-10T05:00:00Z',
  ...over,
})
const items = [
  item({ action: 'payment.create', entity: 'payment', details: { receipt_no: 'RCP-1', amount_poisha: 150000 } }),
  item({ action: 'student.admit', entity: 'student', details: { full_name: 'Rafiq Islam', class_name: 'Class 6' } }),
  item({ action: 'create', entity: 'fee_structure', actor: null, details: { category: 'tuition' } }),
  item({ action: 'robot.dance', entity: 'event' }),
]

function setup() {
  sessionHandlers({ signedIn: true, me: meBody({ permissions: ['audit:read'] }) })
  const calls: string[] = []
  server.use(
    http.get(apiUrl('/api/v1/activity'), ({ request }) => {
      const u = new URL(request.url)
      calls.push(u.search)
      const entity = u.searchParams.get('entity')
      const data = items.filter((i) => !entity || i.entity === entity)
      return HttpResponse.json({ data, meta: { page: 1, page_size: 20, total: data.length, total_pages: 1 } })
    }),
  )
  return calls
}

describe('activity sentences', () => {
  it('picks the words, the subject and the money of an item', () => {
    expect(actionKey({ action: 'payment.create', entity: 'payment' })).toBe('payment_create')
    expect(actionKey({ action: 'create', entity: 'fee_structure' })).toBe('fee_structure_create')
    expect(actionKey({ action: 'attendance.edit_past', entity: 'attendance' })).toBe('attendance_edit_past')
    expect(actionKey({ action: 'robot.dance', entity: 'event' })).toBeNull()
    expect(subjectOf({ details: { full_name: 'Rafiq', receipt_no: 'R-1' } })).toBe('Rafiq')
    expect(subjectOf({ details: { amount_poisha: 5 } })).toBeNull()
    expect(amountOf({ details: { discount_poisha: 2500 } })).toBe(2500)
    expect(amountOf({ details: { amount_poisha: '12' } })).toBeNull()
  })
})

describe('activity log page', () => {
  it('lists who did what and filters by type through the URL', async () => {
    const calls = setup()
    const { router } = renderApp('/activity')
    const table = await screen.findByRole('table', { name: 'Activity log' })
    await within(table).findByText(/collected a payment/)
    const rows = within(table).getAllByRole('row').slice(1)
    expect(rows[0]).toHaveTextContent('Nasrin Akter collected a payment · RCP-1 · ৳1,500.00')
    expect(rows[1]).toHaveTextContent('Nasrin Akter admitted a student · Rafiq Islam')
    expect(rows[2]).toHaveTextContent('System added a fee')
    expect(rows[3]).toHaveTextContent('did robot.dance')

    await userEvent.selectOptions(screen.getByLabelText('Type'), 'Students')
    await waitFor(() => expect(router.state.location.search).toMatchObject({ entity: 'student', page: 1 }))
    await waitFor(() => expect(within(table).getAllByRole('row')).toHaveLength(2))
    expect(calls.at(-1)).toContain('entity=student')
  })

  it('needs audit:read', async () => {
    sessionHandlers({ signedIn: true, me: meBody({ permissions: ['students:read'] }) })
    const { router } = renderApp('/activity')
    await waitFor(() => expect(router.state.location.pathname).toBe('/forbidden'))
  })
})
