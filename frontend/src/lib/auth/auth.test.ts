import { delay, http, HttpResponse } from 'msw'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { api } from '@/lib/api/client'
import { unwrap } from '@/lib/api/errors'
import { apiUrl, server } from '@/test/msw'

import { onSessionExpired, refreshAccessToken } from './refresh'
import { clearAccessToken, getAccessToken, setAccessToken } from './token'

const me = {
  user: { id: 'u1', email: 'a@x.test', full_name: 'Admin', phone: '', locale: 'bn', last_login_at: null },
  school: null,
  roles: ['school_admin'],
  permissions: ['dashboard:admin'],
}
const tokenBody = (t: string) => ({
  access_token: t,
  token_type: 'Bearer',
  expires_in: 900,
  expires_at: '2030-01-01T00:00:00Z',
})
const unauthorized = () =>
  HttpResponse.json({ error: { code: 'unauthorized', message: 'token expired', details: {} } }, { status: 401 })

/** /me accepts only "fresh"; counts refresh calls. */
function backend({ refreshOk = true } = {}) {
  const calls = { refresh: 0, me: 0, authHeaders: [] as (string | null)[] }
  server.use(
    http.post(apiUrl('/api/v1/auth/refresh'), async () => {
      calls.refresh++
      await delay(20) // keep the refresh in flight while the other 401s arrive
      return refreshOk ? HttpResponse.json(tokenBody('fresh')) : unauthorized()
    }),
    http.get(apiUrl('/api/v1/me'), ({ request }) => {
      calls.me++
      calls.authHeaders.push(request.headers.get('Authorization'))
      return request.headers.get('Authorization') === 'Bearer fresh' ? HttpResponse.json(me) : unauthorized()
    }),
  )
  return calls
}

afterEach(() => clearAccessToken())

describe('token refresh', () => {
  it('two parallel 401s share ONE refresh, then both requests succeed', async () => {
    setAccessToken(tokenBody('stale'))
    const calls = backend()

    const [a, b] = await Promise.all([api.GET('/api/v1/me'), api.GET('/api/v1/me')])

    expect(calls.refresh).toBe(1)
    expect(unwrap(a).user.email).toBe('a@x.test')
    expect(unwrap(b).user.email).toBe('a@x.test')
    expect(getAccessToken()).toBe('fresh')
    expect(calls.authHeaders.filter((h) => h === 'Bearer stale')).toHaveLength(2)
  })

  it('five parallel 401s still refresh once', async () => {
    setAccessToken(tokenBody('stale'))
    const calls = backend()
    const results = await Promise.all(Array.from({ length: 5 }, () => api.GET('/api/v1/me')))
    expect(calls.refresh).toBe(1)
    expect(results.every((r) => r.response.ok)).toBe(true)
  })

  it('a late 401 reuses the token another request already refreshed', async () => {
    setAccessToken(tokenBody('stale'))
    const calls = backend()
    await api.GET('/api/v1/me') // refreshes
    // A request that left with the stale token but answers after the refresh:
    setAccessToken(tokenBody('fresh'))
    server.use(
      http.get(apiUrl('/api/v1/me'), ({ request }) =>
        request.headers.get('Authorization') === 'Bearer fresh' ? HttpResponse.json(me) : unauthorized(),
      ),
    )
    const r = await api.GET('/api/v1/me')
    expect(r.response.ok).toBe(true)
    expect(calls.refresh).toBe(1)
  })

  it('replays a POST body after refreshing', async () => {
    setAccessToken(tokenBody('stale'))
    backend()
    const bodies: unknown[] = []
    server.use(
      http.post(apiUrl('/api/v1/auth/change-password'), async ({ request }) => {
        bodies.push(await request.json())
        return request.headers.get('Authorization') === 'Bearer fresh'
          ? new HttpResponse(null, { status: 204 })
          : unauthorized()
      }),
    )
    const body = { current_password: 'Old@12345', new_password: 'New@12345' }
    const r = await api.POST('/api/v1/auth/change-password', { body })
    expect(r.response.status).toBe(204)
    expect(bodies).toEqual([body, body])
  })

  it('when the refresh fails, both requests get 401 and the session expires once', async () => {
    setAccessToken(tokenBody('stale'))
    const calls = backend({ refreshOk: false })
    const expired = vi.fn()
    const off = onSessionExpired(expired)

    const [a, b] = await Promise.all([api.GET('/api/v1/me'), api.GET('/api/v1/me')])
    off()

    expect(calls.refresh).toBe(1)
    expect(a.response.status).toBe(401)
    expect(b.response.status).toBe(401)
    expect(getAccessToken()).toBeNull()
    expect(expired).toHaveBeenCalledOnce()
  })

  it('a signed-out visitor getting 401 does not "expire"', async () => {
    const calls = backend({ refreshOk: false })
    const expired = vi.fn()
    const off = onSessionExpired(expired)
    const r = await api.GET('/api/v1/me')
    off()
    expect(r.response.status).toBe(401)
    expect(calls.refresh).toBe(1)
    expect(expired).not.toHaveBeenCalled()
  })

  it('a wrong password on login never triggers a refresh', async () => {
    const calls = backend()
    server.use(
      http.post(apiUrl('/api/v1/auth/login'), () =>
        HttpResponse.json({ error: { code: 'invalid_credentials', message: 'x', details: {} } }, { status: 401 }),
      ),
    )
    const r = await api.POST('/api/v1/auth/login', { body: { email: 'a@x.test', password: 'nope' } })
    expect(r.response.status).toBe(401)
    expect(calls.refresh).toBe(0)
  })

  it('refreshAccessToken stores the new token and reports failure as null', async () => {
    backend()
    expect(await refreshAccessToken()).toBe('fresh')
    expect(getAccessToken()).toBe('fresh')

    server.use(http.post(apiUrl('/api/v1/auth/refresh'), () => HttpResponse.error()))
    expect(await refreshAccessToken()).toBeNull()
  })
})
