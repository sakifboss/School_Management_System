import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'

import { apiUrl, server } from '@/test/msw'

import { api } from './client'
import { filenameFromContentDisposition } from './download'
import { ApiError, fieldErrors, isApiError, unwrap } from './errors'

describe('api client + unwrap', () => {
  it('returns typed data on success', async () => {
    server.use(http.get(apiUrl('/healthz'), () => HttpResponse.json({ status: 'ok' })))
    const data = unwrap(await api.GET('/healthz'))
    expect(data.status).toBe('ok')
  })

  it('turns the error envelope into an ApiError', async () => {
    server.use(
      http.post(apiUrl('/api/v1/auth/login'), () =>
        HttpResponse.json(
          {
            error: { code: 'validation_failed', message: 'some fields are invalid', details: { email: 'is required' } },
          },
          { status: 422 },
        ),
      ),
    )
    const err = await api
      .POST('/api/v1/auth/login', { body: { email: '', password: '' } })
      .then(unwrap)
      .catch((e: unknown) => e)
    expect(isApiError(err)).toBe(true)
    expect(err).toMatchObject({ status: 422, code: 'validation_failed', isClientError: true })
    expect(fieldErrors(err)).toEqual({ email: 'is required' })
  })

  it('handles a non-JSON failure', async () => {
    server.use(http.get(apiUrl('/healthz'), () => new HttpResponse('bad gateway', { status: 502 })))
    const err = await api
      .GET('/healthz')
      .then(unwrap)
      .catch((e: unknown) => e)
    expect(err).toBeInstanceOf(ApiError)
    expect(err).toMatchObject({ status: 502, code: 'http_502', isClientError: false })
  })

  it('reports an unreachable server as status 0', async () => {
    server.use(http.get(apiUrl('/healthz'), () => HttpResponse.error()))
    const err = await api.GET('/healthz').catch((e: unknown) => e)
    expect(err).toBeInstanceOf(ApiError)
    expect(err).toMatchObject({ status: 0, code: 'network_error', isNetworkError: true })
  })
})

describe('fieldErrors', () => {
  it('flattens nested details to dotted paths', () => {
    const err = new ApiError(422, 'validation_failed', 'x', {
      'student.full_name': 'is required',
      guardians: [{ phone: 'must be 11 digits' }],
      count: 3,
      'guardians[1].phone': 'is already registered',
    })
    expect(fieldErrors(err)).toEqual({
      'student.full_name': 'is required',
      'guardians.0.phone': 'must be 11 digits',
      'guardians.1.phone': 'is already registered',
    })
    expect(fieldErrors(new Error('x'))).toEqual({})
  })
})

describe('filenameFromContentDisposition', () => {
  it.each([
    ['attachment; filename=receipt-RCP-2026-000001.pdf', 'receipt-RCP-2026-000001.pdf'],
    ['attachment; filename="marksheet half yearly.pdf"', 'marksheet half yearly.pdf'],
    ['attachment; filename="a\\"b.pdf"', 'a"b.pdf'],
    ["attachment; filename*=UTF-8''%E0%A6%A8%E0%A7%8B%E0%A6%9F%E0%A6%BF%E0%A6%B6.pdf", 'নোটিশ.pdf'],
    ['attachment; filename="fallback.pdf"; filename*=UTF-8\'\'real.pdf', 'real.pdf'],
    [null, 'download.bin'],
    ['inline', 'download.bin'],
  ])('%s -> %s', (header, want) => {
    expect(filenameFromContentDisposition(header, 'download.bin')).toBe(want)
  })
})
