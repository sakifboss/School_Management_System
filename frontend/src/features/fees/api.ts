import { keepPreviousData, queryOptions, useMutation, useQueryClient } from '@tanstack/react-query'

import { api } from '@/lib/api/client'
import { saveResponse } from '@/lib/api/download'
import { isApiError, unwrap } from '@/lib/api/errors'
import type { components, paths } from '@/lib/api/schema'

export type FeeHead = components['schemas']['FeeHead']
export type FeeHeadInput = components['schemas']['FeeHeadRequest']
export type FeeStructure = components['schemas']['FeeStructure']
export type Invoice = components['schemas']['Invoice']
export type InvoiceStatus = Invoice['status']
export type Payment = components['schemas']['Payment']
export type FeeStudent = components['schemas']['FeeStudent']
export type StructureParams = NonNullable<paths['/api/v1/fee-structures']['get']['parameters']['query']>
export type CreateStructureInput = paths['/api/v1/fee-structures']['post']['requestBody']['content']['application/json']
export type UpdateStructureInput =
  paths['/api/v1/fee-structures/{id}']['put']['requestBody']['content']['application/json']
export type GenerateInput = paths['/api/v1/invoices/generate']['post']['requestBody']['content']['application/json']
export type GenerateResult =
  paths['/api/v1/invoices/generate']['post']['responses']['200']['content']['application/json']
export type PaymentInput = paths['/api/v1/payments']['post']['requestBody']['content']['application/json']
export type DuesParams = NonNullable<paths['/api/v1/fees/dues']['get']['parameters']['query']>
export type Dues = paths['/api/v1/fees/dues']['get']['responses']['200']['content']['application/json']
export type Collections = paths['/api/v1/fees/collections']['get']['responses']['200']['content']['application/json']
export type Statement =
  paths['/api/v1/fees/statements/{enrollmentId}']['get']['responses']['200']['content']['application/json']

/** Query keys: [module, entity, params] (CLAUDE.md rule 1). */
export const feeKeys = {
  all: ['fees'] as const,
  heads: () => [...feeKeys.all, 'heads'] as const,
  structures: () => [...feeKeys.all, 'structures'] as const,
  structureList: (params: StructureParams) => [...feeKeys.structures(), params] as const,
  /** Everything that changes when money moves or invoices are made. */
  money: () => [...feeKeys.all, 'money'] as const,
  invoice: (id: string) => [...feeKeys.money(), 'invoice', id] as const,
  dues: (params: DuesParams) => [...feeKeys.money(), 'dues', params] as const,
  collections: (from: string, to: string) => [...feeKeys.money(), 'collections', from, to] as const,
  statement: (enrollmentId: string) => [...feeKeys.money(), 'statement', enrollmentId] as const,
  payment: (id: string) => [...feeKeys.money(), 'payment', id] as const,
}

// ---------------------------------------------------------------- setup

export const feeHeadsQuery = queryOptions({
  queryKey: feeKeys.heads(),
  queryFn: async () => unwrap(await api.GET('/api/v1/fee-heads')).data,
})

/** Fee amounts per class (the active year unless one is given). */
export function feeStructuresQuery(params: StructureParams) {
  return queryOptions({
    queryKey: feeKeys.structureList(params),
    queryFn: async () => unwrap(await api.GET('/api/v1/fee-structures', { params: { query: params } })).data,
  })
}

export function useSaveFeeHead() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, body }: { id?: string; body: FeeHeadInput }) =>
      id
        ? unwrap(await api.PUT('/api/v1/fee-heads/{id}', { params: { path: { id } }, body }))
        : unwrap(await api.POST('/api/v1/fee-heads', { body })),
    // Structures show the head's name.
    onSuccess: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: feeKeys.heads() }),
        qc.invalidateQueries({ queryKey: feeKeys.structures() }),
      ]),
  })
}

export function useDeleteFeeHead() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => unwrap(await api.DELETE('/api/v1/fee-heads/{id}', { params: { path: { id } } })),
    onSuccess: () => qc.invalidateQueries({ queryKey: feeKeys.heads() }),
  })
}

export function useCreateFeeStructure() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (body: CreateStructureInput) => unwrap(await api.POST('/api/v1/fee-structures', { body })),
    onSuccess: () => qc.invalidateQueries({ queryKey: feeKeys.structures() }),
  })
}

export function useUpdateFeeStructure() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, body }: { id: string; body: UpdateStructureInput }) =>
      unwrap(await api.PUT('/api/v1/fee-structures/{id}', { params: { path: { id } }, body })),
    onSuccess: () => qc.invalidateQueries({ queryKey: feeKeys.structures() }),
  })
}

export function useDeleteFeeStructure() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) =>
      unwrap(await api.DELETE('/api/v1/fee-structures/{id}', { params: { path: { id } } })),
    onSuccess: () => qc.invalidateQueries({ queryKey: feeKeys.structures() }),
  })
}

/** Monthly invoices for every active enrollment (idempotent in the API). */
export function useGenerateInvoices() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (body: GenerateInput) => unwrap(await api.POST('/api/v1/invoices/generate', { body })),
    onSuccess: () => qc.invalidateQueries({ queryKey: feeKeys.money() }),
  })
}

// ---------------------------------------------------------------- money

/** One invoice with its items and payments. */
export function invoiceQuery(id: string) {
  return queryOptions({
    queryKey: feeKeys.invoice(id),
    queryFn: async () => unwrap(await api.GET('/api/v1/invoices/{id}', { params: { path: { id } } })),
  })
}

/** Unpaid and partial invoices with the API's totals (which cover all pages). */
export function duesQuery(params: DuesParams) {
  return queryOptions({
    queryKey: feeKeys.dues(params),
    queryFn: async () => unwrap(await api.GET('/api/v1/fees/dues', { params: { query: params } })),
    placeholderData: keepPreviousData,
  })
}

export function collectionsQuery(from: string, to: string) {
  return queryOptions({
    queryKey: feeKeys.collections(from, to),
    queryFn: async () =>
      unwrap(
        await api.GET('/api/v1/fees/collections', { params: { query: { from, to, format: 'json' } } }),
      ) as Collections,
    placeholderData: keepPreviousData,
  })
}

/** One enrollment's invoices and totals (billed, discount, paid, due) from the API. */
export function statementQuery(enrollmentId: string) {
  return queryOptions({
    queryKey: feeKeys.statement(enrollmentId),
    queryFn: async () =>
      unwrap(await api.GET('/api/v1/fees/statements/{enrollmentId}', { params: { path: { enrollmentId } } })),
  })
}

export function paymentQuery(id: string) {
  return queryOptions({
    queryKey: feeKeys.payment(id),
    queryFn: async () => unwrap(await api.GET('/api/v1/payments/{id}', { params: { path: { id } } })),
  })
}

/** Takes a payment; dues, statements, collections and the invoice refresh afterwards. */
export function useCollectPayment() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (body: PaymentInput) => unwrap(await api.POST('/api/v1/payments', { body })),
    onSuccess: async (payment) => {
      qc.setQueryData(feeKeys.payment(payment.id), payment)
      // Dashboards show today's collection.
      await Promise.all([
        qc.invalidateQueries({ queryKey: feeKeys.money() }),
        qc.invalidateQueries({ queryKey: ['dashboard'] }),
      ])
    },
    // Paid or cancelled at another counter meanwhile: show the invoice as it is now.
    onError: (err) => {
      if (isApiError(err) && err.code === 'invoice_closed') void qc.invalidateQueries({ queryKey: feeKeys.money() })
    },
  })
}

export function useSetDiscount(invoiceId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (body: { amount_poisha: number; reason: string }) =>
      unwrap(await api.POST('/api/v1/invoices/{id}/discount', { params: { path: { id: invoiceId } }, body })),
    onSuccess: async (invoice) => {
      qc.setQueryData(feeKeys.invoice(invoice.id), invoice)
      await qc.invalidateQueries({ queryKey: feeKeys.money() })
    },
  })
}

export function useCancelInvoice(invoiceId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (reason: string) =>
      unwrap(await api.POST('/api/v1/invoices/{id}/cancel', { params: { path: { id: invoiceId } }, body: { reason } })),
    onSuccess: async (invoice) => {
      qc.setQueryData(feeKeys.invoice(invoice.id), invoice)
      await qc.invalidateQueries({ queryKey: feeKeys.money() })
    },
  })
}

/** The money receipt PDF, saved under the API's filename (rule 10). */
export async function downloadReceiptPdf(paymentId: string) {
  const { data, error, response } = await api.GET('/api/v1/payments/{id}/receipt.pdf', {
    params: { path: { id: paymentId } },
    parseAs: 'blob',
  })
  // Errors are still JSON ({"error": {"code": "pdf_unavailable"}}), so pass them on.
  unwrap({ data, error, response })
  saveResponse(data as Blob, response, 'receipt.pdf')
}

/** The collection report as the API's CSV (opens in Excel), saved under its filename (rule 10). */
export async function downloadCollectionsCsv(from: string, to: string) {
  const { data, error, response } = await api.GET('/api/v1/fees/collections', {
    params: { query: { from, to, format: 'csv' } },
    parseAs: 'blob',
  })
  unwrap({ data, error, response })
  saveResponse(data as Blob, response, `collections-${from}-to-${to}.csv`)
}
