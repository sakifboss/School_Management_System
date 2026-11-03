import { expect, test as base, type Page } from '@playwright/test'

/**
 * A tiny fake of the auth API for browser tests (CI has no Go API here):
 * one user, a refresh "cookie" kept in this object, and the same JSON shapes
 * as openapi.yaml. Test code only; the app always talks to the real API.
 */
export async function mockAuthApi(
  page: Page,
  { signedIn = false, roles = ['school_admin'], permissions = ['dashboard:admin'] } = {},
) {
  const state = { cookie: signedIn, refreshCalls: 0 }
  const json = (status: number, body: unknown) => ({
    status,
    contentType: 'application/json',
    body: JSON.stringify(body),
  })
  const token = { access_token: 'e2e-token', token_type: 'Bearer', expires_in: 900, expires_at: '2030-01-01T00:00:00Z' }
  const me = {
    user: {
      id: 'u1',
      email: 'admin@dms.edu.bd',
      full_name: 'Rahim Uddin',
      phone: '',
      locale: 'bn',
      last_login_at: null,
    },
    school: {
      id: 's1',
      name: 'Dhaka Model School',
      code: 'dms',
      address: '',
      phone: '',
      email: null,
      timezone: 'Asia/Dhaka',
    },
    roles,
    permissions,
  }
  const err = (status: number, code: string) => json(status, { error: { code, message: code, details: {} } })

  await page.route('**/api/v1/**', async (route) => {
    const req = route.request()
    const path = new URL(req.url()).pathname
    if (path === '/api/v1/auth/refresh') {
      state.refreshCalls++
      return route.fulfill(state.cookie ? json(200, token) : err(401, 'invalid_refresh_token'))
    }
    if (path === '/api/v1/auth/login') {
      const body = req.postDataJSON() as { password: string }
      if (body.password !== 'Admin@12345') return route.fulfill(err(401, 'invalid_credentials'))
      state.cookie = true
      return route.fulfill(json(200, token))
    }
    if (path === '/api/v1/auth/logout') {
      state.cookie = false
      return route.fulfill({ status: 204 })
    }
    if (path === '/api/v1/me') {
      return route.fulfill(
        req.headers()['authorization'] === 'Bearer e2e-token' ? json(200, me) : err(401, 'unauthorized'),
      )
    }
    return route.fulfill(err(404, 'not_mocked'))
  })
  return state
}

/**
 * Every test fails if the page logs an uncaught error or a console.error
 * (e.g. a React warning). Chrome's own "Failed to load resource" lines for
 * expected 401/422 answers are not app errors and are ignored.
 */
export const test = base.extend<{ noConsoleErrors: void }>({
  noConsoleErrors: [
    async ({ page }, use) => {
      const errors: string[] = []
      page.on('pageerror', (e) => errors.push(e.message))
      page.on('console', (m) => {
        if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push(m.text())
      })
      await use()
      expect(errors).toEqual([])
    },
    { auto: true },
  ],
})

export { expect }
