import { http, HttpResponse } from 'msw'

import type { components } from '@/lib/api/schema'

import { apiUrl, server } from './msw'
import { apiError } from './render-app'
import { fakeStudentsApi } from './students-fake'

type FeeHead = components['schemas']['FeeHead']
type FeeStructure = components['schemas']['FeeStructure']
type Invoice = components['schemas']['Invoice']
type Payment = components['schemas']['Payment']

let seq = 7000
const id = () => `01927f00-0000-7000-8000-${String(++seq).padStart(12, '0')}`
const now = '2026-03-01T04:00:00Z'

/**
 * In-memory fees API on top of the students fake (same JSON shapes and error
 * codes as openapi.yaml). Money is integer poisha throughout, like the API.
 */
export function fakeFeesApi() {
  const students = fakeStudentsApi()
  const { academics, six, year, db: sdb } = students
  const db = {
    heads: [] as FeeHead[],
    structures: [] as FeeStructure[],
    invoices: [] as Invoice[],
    payments: [] as Payment[],
    calls: [] as string[],
    pdfUnavailable: false,
    receiptSeq: 0,
  }

  const addHead = (name: string, name_bn = '') => {
    const h = { id: id(), name, name_bn, created_at: now, updated_at: now }
    db.heads.push(h)
    db.heads.sort((a, b) => a.name.localeCompare(b.name))
    return h
  }
  const addStructure = (classId: string, head: FeeHead, amount: number, frequency: 'monthly' | 'yearly') => {
    const c = academics.db.classes.find((x) => x.id === classId)!
    const s: FeeStructure = {
      id: id(),
      academic_year_id: year.id,
      class_id: classId,
      class_name: c.name,
      fee_head_id: head.id,
      fee_head_name: head.name,
      amount_poisha: amount,
      frequency,
      created_at: now,
      updated_at: now,
    }
    db.structures.push(s)
    return s
  }

  function feeStudent(enrollmentId: string) {
    const e = sdb.enrollments.find((x) => x.id === enrollmentId)!
    const st = sdb.students.find((x) => x.id === e.student_id)!
    return {
      enrollment_id: e.id,
      student_code: st.student_code,
      full_name: st.full_name,
      full_name_bn: st.full_name_bn,
      class_name: e.class_name,
      section_name: e.section_name,
      roll: e.roll,
    }
  }
  const recompute = (inv: Invoice) => {
    inv.due_poisha = inv.total_poisha - inv.discount_poisha - inv.paid_poisha
    if (inv.status === 'cancelled') return
    inv.status =
      inv.discount_poisha >= inv.total_poisha
        ? 'waived'
        : inv.due_poisha === 0
          ? 'paid'
          : inv.paid_poisha > 0
            ? 'partial'
            : 'unpaid'
  }

  /** Test setup: one invoice for an enrollment. */
  function addInvoice(enrollmentId: string, month: string, items: [string, number][], paid = 0) {
    const e = sdb.enrollments.find((x) => x.id === enrollmentId)!
    const total = items.reduce((s, [, a]) => s + a, 0)
    const inv: Invoice = {
      id: id(),
      invoice_no: `INV-${month.replace('-', '')}-${String(db.invoices.length + 1).padStart(4, '0')}`,
      student: feeStudent(enrollmentId),
      class_id: e.class_id,
      section_id: e.section_id,
      month,
      issue_date: `${month}-01`,
      due_date: `${month}-10`,
      total_poisha: total,
      discount_poisha: 0,
      paid_poisha: 0,
      due_poisha: total,
      status: 'unpaid',
      items: items.map(([description, amount_poisha]) => ({
        fee_head_id: db.heads.find((h) => description.startsWith(h.name))?.id ?? 'h',
        description,
        amount_poisha,
      })),
      payments: [],
      created_at: now,
    }
    db.invoices.push(inv)
    if (paid > 0) pay(inv, paid, 'cash', '', '2026-03-05T05:00:00Z')
    return inv
  }

  function pay(inv: Invoice, amount: number, method: 'cash' | 'bank', reference: string, at = '2026-03-10T05:00:00Z') {
    const p: Payment = {
      id: id(),
      receipt_no: `RCP-2026-${String(++db.receiptSeq).padStart(6, '0')}`,
      invoice_id: inv.id,
      invoice_no: inv.invoice_no,
      student: inv.student,
      amount_poisha: amount,
      method,
      reference,
      notes: '',
      paid_at: at,
      received_by: null,
    }
    db.payments.push(p)
    inv.payments.push(p)
    inv.paid_poisha += amount
    recompute(inv)
    return p
  }

  const page = <T>(rows: T[], u: URL) => {
    const p = Number(u.searchParams.get('page') ?? 1)
    const size = Number(u.searchParams.get('page_size') ?? 20)
    return {
      data: rows.slice((p - 1) * size, p * size),
      meta: { page: p, page_size: size, total: rows.length, total_pages: Math.max(1, Math.ceil(rows.length / size)) },
    }
  }
  const findInvoice = (invoiceId: unknown) => db.invoices.find((i) => i.id === invoiceId)
  const listed = (inv: Invoice) => ({ ...inv, items: [], payments: [] }) // lists don't carry them

  server.use(
    http.get(apiUrl('/api/v1/fee-heads'), () => HttpResponse.json({ data: db.heads })),
    http.post(apiUrl('/api/v1/fee-heads'), async ({ request }) => {
      const b = (await request.json()) as { name: string; name_bn?: string }
      db.calls.push(`POST head ${b.name}`)
      if (db.heads.some((h) => h.name === b.name)) return apiError(409, 'duplicate', { name: 'is already used' })
      return HttpResponse.json(addHead(b.name, b.name_bn ?? ''), { status: 201 })
    }),
    http.put(apiUrl('/api/v1/fee-heads/:id'), async ({ request, params }) => {
      const h = db.heads.find((x) => x.id === params.id)
      if (!h) return apiError(404, 'fee_head_not_found')
      Object.assign(h, (await request.json()) as object)
      for (const s of db.structures) if (s.fee_head_id === h.id) s.fee_head_name = h.name
      return HttpResponse.json(h)
    }),
    http.delete(apiUrl('/api/v1/fee-heads/:id'), ({ params }) => {
      if (db.structures.some((s) => s.fee_head_id === params.id)) return apiError(409, 'fee_head_in_use')
      db.heads = db.heads.filter((h) => h.id !== params.id)
      db.calls.push('DELETE head')
      return new HttpResponse(null, { status: 204 })
    }),

    http.get(apiUrl('/api/v1/fee-structures'), ({ request }) => {
      const classId = new URL(request.url).searchParams.get('class_id')
      return HttpResponse.json({ data: db.structures.filter((s) => !classId || s.class_id === classId) })
    }),
    http.post(apiUrl('/api/v1/fee-structures'), async ({ request }) => {
      const b = (await request.json()) as {
        class_id: string
        fee_head_id: string
        amount_poisha: number
        frequency: 'monthly' | 'yearly'
      }
      db.calls.push(`POST structure ${JSON.stringify(b)}`)
      if (db.structures.some((s) => s.class_id === b.class_id && s.fee_head_id === b.fee_head_id))
        return apiError(409, 'duplicate', { fee_head_id: 'is already used' })
      const head = db.heads.find((h) => h.id === b.fee_head_id)!
      return HttpResponse.json(addStructure(b.class_id, head, b.amount_poisha, b.frequency), { status: 201 })
    }),
    http.put(apiUrl('/api/v1/fee-structures/:id'), async ({ request, params }) => {
      const s = db.structures.find((x) => x.id === params.id)
      if (!s) return apiError(404, 'fee_structure_not_found')
      const b = (await request.json()) as { amount_poisha: number; frequency: 'monthly' | 'yearly' }
      db.calls.push(`PUT structure ${JSON.stringify(b)}`)
      Object.assign(s, b)
      return HttpResponse.json(s)
    }),
    http.delete(apiUrl('/api/v1/fee-structures/:id'), ({ params }) => {
      db.structures = db.structures.filter((s) => s.id !== params.id)
      db.calls.push('DELETE structure')
      return new HttpResponse(null, { status: 204 })
    }),

    http.post(apiUrl('/api/v1/invoices/generate'), async ({ request }) => {
      const b = (await request.json()) as { month: string; class_id?: string; due_day?: number }
      db.calls.push(`POST generate ${JSON.stringify(b)}`)
      if (b.month < year.start_date.slice(0, 7) || b.month > year.end_date.slice(0, 7))
        return apiError(422, 'validation_failed', { month: 'must be inside the active academic year' })
      let created = 0
      let skipped = 0
      let noFees = 0
      for (const e of sdb.enrollments.filter(
        (x) => x.status === 'active' && (!b.class_id || x.class_id === b.class_id),
      )) {
        if (db.invoices.some((i) => i.student.enrollment_id === e.id && i.month === b.month)) {
          skipped++
          continue
        }
        const items = db.structures
          .filter((s) => s.class_id === e.class_id && s.frequency === 'monthly')
          .map((s) => [s.fee_head_name, s.amount_poisha] as [string, number])
        if (items.length === 0) {
          noFees++
          continue
        }
        addInvoice(e.id, b.month, items)
        created++
      }
      return HttpResponse.json({ month: b.month, created, skipped, no_fees: noFees })
    }),
    http.get(apiUrl('/api/v1/invoices/:id'), ({ params }) => {
      const inv = findInvoice(params.id)
      return inv ? HttpResponse.json(inv) : apiError(404, 'invoice_not_found')
    }),
    http.post(apiUrl('/api/v1/invoices/:id/discount'), async ({ request, params }) => {
      const inv = findInvoice(params.id)
      if (!inv) return apiError(404, 'invoice_not_found')
      const b = (await request.json()) as { amount_poisha: number; reason: string }
      db.calls.push(`POST discount ${b.amount_poisha} ${b.reason}`)
      if (inv.status === 'cancelled') return apiError(409, 'invoice_closed')
      if (b.amount_poisha + inv.paid_poisha > inv.total_poisha)
        return apiError(422, 'validation_failed', { amount_poisha: "discount + paid can't exceed the total" })
      inv.discount_poisha = b.amount_poisha
      recompute(inv)
      return HttpResponse.json(inv)
    }),
    http.post(apiUrl('/api/v1/invoices/:id/cancel'), async ({ request, params }) => {
      const inv = findInvoice(params.id)
      if (!inv) return apiError(404, 'invoice_not_found')
      const b = (await request.json()) as { reason: string }
      db.calls.push(`POST cancel ${b.reason}`)
      if (inv.paid_poisha > 0) return apiError(409, 'invoice_has_payments')
      inv.status = 'cancelled'
      return HttpResponse.json(inv)
    }),

    http.post(apiUrl('/api/v1/payments'), async ({ request }) => {
      const b = (await request.json()) as {
        invoice_id: string
        amount_poisha: number
        method?: 'cash' | 'bank'
        reference?: string
      }
      db.calls.push(`POST payment ${JSON.stringify(b)}`)
      const inv = findInvoice(b.invoice_id)
      if (!inv) return apiError(404, 'invoice_not_found')
      if (inv.status === 'cancelled' || inv.status === 'paid' || inv.status === 'waived')
        return apiError(409, 'invoice_closed')
      if (b.amount_poisha > inv.due_poisha)
        return apiError(422, 'validation_failed', { amount_poisha: 'more than the due amount' })
      return HttpResponse.json(pay(inv, b.amount_poisha, b.method ?? 'cash', b.reference ?? ''), { status: 201 })
    }),
    http.get(apiUrl('/api/v1/payments/:id'), ({ params }) => {
      const p = db.payments.find((x) => x.id === params.id)
      return p ? HttpResponse.json(p) : apiError(404, 'payment_not_found')
    }),
    http.get(apiUrl('/api/v1/payments/:id/receipt.pdf'), ({ params }) => {
      db.calls.push('GET receipt pdf')
      if (db.pdfUnavailable) return apiError(503, 'pdf_unavailable')
      const p = db.payments.find((x) => x.id === params.id)
      if (!p) return apiError(404, 'payment_not_found')
      return new HttpResponse('%PDF-1.4', {
        headers: {
          'Content-Type': 'application/pdf',
          'Content-Disposition': `attachment; filename=receipt-${p.receipt_no}.pdf`,
        },
      })
    }),

    http.get(apiUrl('/api/v1/fees/dues'), ({ request }) => {
      const u = new URL(request.url)
      const f = (k: string) => u.searchParams.get(k)
      const rows = db.invoices.filter(
        (i) =>
          (i.status === 'unpaid' || i.status === 'partial') &&
          (!f('month') || i.month === f('month')) &&
          (!f('class_id') || i.class_id === f('class_id')) &&
          (!f('section_id') || i.section_id === f('section_id')) &&
          (!f('enrollment_id') || i.student.enrollment_id === f('enrollment_id')),
      )
      db.calls.push(`GET dues ${u.search}`)
      const sum = (k: 'total_poisha' | 'discount_poisha' | 'paid_poisha' | 'due_poisha') =>
        rows.reduce((s, i) => s + i[k], 0)
      return HttpResponse.json({
        ...page(rows.map(listed), u),
        totals: {
          invoices: rows.length,
          total_poisha: sum('total_poisha'),
          discount_poisha: sum('discount_poisha'),
          paid_poisha: sum('paid_poisha'),
          due_poisha: sum('due_poisha'),
        },
      })
    }),
    http.get(apiUrl('/api/v1/fees/collections'), ({ request }) => {
      const u = new URL(request.url)
      const from = u.searchParams.get('from') ?? '2026-03-10'
      const to = u.searchParams.get('to') ?? from
      db.calls.push(`GET collections ${from}..${to}`)
      if (to < from) return apiError(422, 'validation_failed', { to: 'must not be before from' })
      const rows = db.payments.filter((p) => p.paid_at.slice(0, 10) >= from && p.paid_at.slice(0, 10) <= to)
      if (u.searchParams.get('format') === 'csv') {
        db.calls.push(`GET collections csv ${from}..${to}`)
        return new HttpResponse('﻿receipt_no,amount_taka\n', {
          headers: {
            'Content-Type': 'text/csv; charset=utf-8',
            'Content-Disposition': `attachment; filename=collections-${from}-to-${to}.csv`,
          },
        })
      }
      const days = [...new Set(rows.map((p) => p.paid_at.slice(0, 10)))].sort()
      return HttpResponse.json({
        from,
        to,
        count: rows.length,
        amount_poisha: rows.reduce((s, p) => s + p.amount_poisha, 0),
        by_method: {
          cash: rows.filter((p) => p.method === 'cash').reduce((s, p) => s + p.amount_poisha, 0),
          bank: rows.filter((p) => p.method === 'bank').reduce((s, p) => s + p.amount_poisha, 0),
        },
        by_day: days.map((d) => {
          const r = rows.filter((p) => p.paid_at.startsWith(d))
          return { date: d, count: r.length, amount_poisha: r.reduce((s, p) => s + p.amount_poisha, 0) }
        }),
        payments: rows,
      })
    }),
    http.get(apiUrl('/api/v1/fees/statements/:enrollmentId'), ({ params }) => {
      const eid = String(params.enrollmentId)
      if (!sdb.enrollments.some((e) => e.id === eid)) return apiError(404, 'enrollment_not_found')
      const invoices = db.invoices.filter((i) => i.student.enrollment_id === eid)
      const counted = invoices.filter((i) => i.status !== 'cancelled')
      const sum = (k: 'total_poisha' | 'discount_poisha' | 'paid_poisha' | 'due_poisha') =>
        counted.reduce((s, i) => s + i[k], 0)
      return HttpResponse.json({
        student: feeStudent(eid),
        billed_poisha: sum('total_poisha'),
        discount_poisha: sum('discount_poisha'),
        paid_poisha: sum('paid_poisha'),
        due_poisha: sum('due_poisha'),
        // Like the real API today: statement invoices come without items and payments.
        invoices: invoices.map(listed),
      })
    }),
  )

  return { ...students, fees: db, addHead, addStructure, addInvoice, pay, six }
}

export const FEES_ADMIN = [
  'fees:read',
  'fees:write',
  'payments:write',
  'fees:waive',
  'students:read',
  'academics:read',
  'sections:all',
]
export const FEES_ACCOUNTANT = [
  'fees:read',
  'fees:write',
  'payments:write',
  'students:read',
  'academics:read',
  'sections:all',
]
