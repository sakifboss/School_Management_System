import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'

import { QueryClientProvider } from '@tanstack/react-query'

import { Can } from '@/components/common/can'
import { hasPermission, isPortalOnly, requirePermission, safeRedirect } from '@/lib/auth/permissions'
import { setAccessToken } from '@/lib/auth/token'
import { createQueryClient } from '@/lib/query-client'
import { apiUrl, server } from '@/test/msw'
import { apiError, meBody, renderApp, sessionHandlers, tokenBody } from '@/test/render-app'

import { authKeys } from './api'

const dashboardHeading = () => screen.findByRole('heading', { level: 1, name: 'Dashboard' })

describe('route guards and session', () => {
  it('sends a signed-out visitor to /login with a redirect back', async () => {
    sessionHandlers({ signedIn: false })
    const { router } = renderApp('/account/password')
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/login')
    expect(router.state.location.search).toEqual({ redirect: '/account/password' })
  })

  it('restores the session from the refresh cookie on page load', async () => {
    sessionHandlers({ signedIn: true })
    renderApp('/')
    expect(await dashboardHeading()).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Account menu' })).toBeInTheDocument()
  })

  it('signs in, then goes back to the page that was asked for', async () => {
    sessionHandlers({ signedIn: false })
    const { router } = renderApp('/account/password')
    await screen.findByRole('heading', { name: 'Sign in' })

    await userEvent.type(screen.getByLabelText('Email'), 'admin@dms.edu.bd')
    await userEvent.type(screen.getByLabelText('Password', { selector: 'input' }), 'Admin@12345')
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))

    expect(await screen.findByRole('heading', { level: 1, name: 'Change password' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/account/password')
  })

  it('shows "Email or password is incorrect" on a wrong password', async () => {
    sessionHandlers({ signedIn: false })
    renderApp('/login')
    await screen.findByRole('heading', { name: 'Sign in' })
    await userEvent.type(screen.getByLabelText('Email'), 'admin@dms.edu.bd')
    await userEvent.type(screen.getByLabelText('Password', { selector: 'input' }), 'nope')
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(await screen.findByText('Email or password is incorrect.')).toBeInTheDocument()
  })

  it('validates on the client before calling the API', async () => {
    sessionHandlers({ signedIn: false })
    let loginCalls = 0
    server.use(
      http.post(apiUrl('/api/v1/auth/login'), () => {
        loginCalls++
        return HttpResponse.json(tokenBody())
      }),
    )
    renderApp('/login')
    await screen.findByRole('heading', { name: 'Sign in' })
    await userEvent.type(screen.getByLabelText('Email'), 'not-an-email')
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(await screen.findByText('Enter a valid email address.')).toBeInTheDocument()
    expect(screen.getByText('This field is required.')).toBeInTheDocument()
    expect(screen.getByLabelText('Email')).toHaveAttribute('aria-invalid', 'true')
    expect(loginCalls).toBe(0)
  })

  it('puts API field errors on the matching input', async () => {
    sessionHandlers({ signedIn: false })
    server.use(
      http.post(apiUrl('/api/v1/auth/login'), () =>
        apiError(422, 'validation_failed', { email: 'is not a school address' }),
      ),
    )
    renderApp('/login')
    await screen.findByRole('heading', { name: 'Sign in' })
    await userEvent.type(screen.getByLabelText('Email'), 'a@b.co')
    await userEvent.type(screen.getByLabelText('Password', { selector: 'input' }), 'x')
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(await screen.findByText('is not a school address')).toBeInTheDocument()
  })

  it('signs out from the user menu', async () => {
    sessionHandlers({ signedIn: true })
    const { router } = renderApp('/')
    await dashboardHeading()
    await userEvent.click(screen.getByRole('button', { name: 'Account menu' }))
    const menu = await screen.findByRole('menu')
    expect(menu).toHaveTextContent('Rahim Uddin')
    expect(menu).toHaveTextContent('Dhaka Model School')
    await userEvent.click(within(menu).getByRole('menuitem', { name: 'Sign out' }))
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/login')
  })

  it('sends guardians and students to the portal', async () => {
    sessionHandlers({ signedIn: true, me: meBody({ roles: ['guardian'], permissions: [] }) })
    const { router } = renderApp('/')
    expect(await screen.findByRole('heading', { level: 1, name: 'Portal' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/portal')
  })

  it('a session that expires mid-use goes back to sign in', async () => {
    sessionHandlers({ signedIn: true })
    const { router, queryClient } = renderApp('/')
    await dashboardHeading()
    // The cookie dies and the access token is no longer accepted.
    server.use(
      http.post(apiUrl('/api/v1/auth/refresh'), () => apiError(401, 'invalid_refresh_token')),
      http.get(apiUrl('/api/v1/me'), () => apiError(401, 'unauthorized')),
    )
    await queryClient.refetchQueries({ queryKey: authKeys.me() }).catch(() => undefined)
    await waitFor(() => expect(router.state.location.pathname).toBe('/login'))
    expect(await screen.findByText('Your session has ended. Please sign in again.')).toBeInTheDocument()
  })
})

describe('password pages', () => {
  it('reset: a link without a token asks for a new one', async () => {
    sessionHandlers({ signedIn: false })
    renderApp('/reset-password')
    expect(await screen.findByText('This reset link is incomplete. Request a new one.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Request a new link' })).toHaveAttribute('href', '/forgot-password')
  })

  it('reset: checks the passwords match, then saves and goes to sign in', async () => {
    sessionHandlers({ signedIn: false })
    let sent: unknown
    server.use(
      http.post(apiUrl('/api/v1/auth/reset-password'), async ({ request }) => {
        sent = await request.json()
        return new HttpResponse(null, { status: 204 })
      }),
    )
    const { router } = renderApp('/reset-password?token=abc123')
    await screen.findByRole('heading', { name: 'Set a new password' })
    await userEvent.type(screen.getByLabelText('New password', { selector: 'input' }), 'NewPass@123')
    await userEvent.type(screen.getByLabelText('Confirm new password', { selector: 'input' }), 'Different@1')
    await userEvent.click(screen.getByRole('button', { name: 'Save password' }))
    expect(await screen.findByText('The passwords do not match.')).toBeInTheDocument()

    await userEvent.clear(screen.getByLabelText('Confirm new password', { selector: 'input' }))
    await userEvent.type(screen.getByLabelText('Confirm new password', { selector: 'input' }), 'NewPass@123')
    await userEvent.click(screen.getByRole('button', { name: 'Save password' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/login'))
    expect(sent).toEqual({ token: 'abc123', new_password: 'NewPass@123' })
  })

  it('reset: an expired link says so', async () => {
    sessionHandlers({ signedIn: false })
    server.use(http.post(apiUrl('/api/v1/auth/reset-password'), () => apiError(400, 'invalid_reset_token')))
    renderApp('/reset-password?token=old')
    await screen.findByRole('heading', { name: 'Set a new password' })
    await userEvent.type(screen.getByLabelText('New password', { selector: 'input' }), 'NewPass@123')
    await userEvent.type(screen.getByLabelText('Confirm new password', { selector: 'input' }), 'NewPass@123')
    await userEvent.click(screen.getByRole('button', { name: 'Save password' }))
    expect(await screen.findByText('This reset link is invalid or has expired.')).toBeInTheDocument()
  })

  it('forgot: shows the same message whether or not the email exists', async () => {
    sessionHandlers({ signedIn: false })
    server.use(
      http.post(apiUrl('/api/v1/auth/forgot-password'), () =>
        HttpResponse.json({ message: 'If that email is registered, a reset link has been sent.' }, { status: 202 }),
      ),
    )
    renderApp('/forgot-password')
    await userEvent.type(await screen.findByLabelText('Email'), 'someone@dms.edu.bd')
    await userEvent.click(screen.getByRole('button', { name: 'Send reset link' }))
    expect(await screen.findByText('Check your email')).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('someone@dms.edu.bd')
  })

  it('change: a wrong current password is shown on that field', async () => {
    sessionHandlers({ signedIn: true })
    server.use(
      http.post(apiUrl('/api/v1/auth/change-password'), () =>
        apiError(422, 'validation_failed', { current_password: 'is incorrect' }),
      ),
    )
    renderApp('/account/password')
    await screen.findByRole('heading', { level: 1, name: 'Change password' })
    await userEvent.type(screen.getByLabelText('Current password', { selector: 'input' }), 'Wrong@123')
    await userEvent.type(screen.getByLabelText('New password', { selector: 'input' }), 'NewPass@123')
    await userEvent.type(screen.getByLabelText('Confirm new password', { selector: 'input' }), 'NewPass@123')
    await userEvent.click(screen.getByRole('button', { name: 'Save password' }))
    expect(await screen.findByText('Current password is incorrect.')).toBeInTheDocument()
    expect(screen.getByLabelText('Current password', { selector: 'input' })).toHaveAttribute('aria-invalid', 'true')
  })

  it('password fields have a show/hide button', async () => {
    sessionHandlers({ signedIn: false })
    renderApp('/login')
    const input = await screen.findByLabelText('Password', { selector: 'input' })
    expect(input).toHaveAttribute('type', 'password')
    await userEvent.click(screen.getByRole('button', { name: 'Show password' }))
    expect(input).toHaveAttribute('type', 'text')
    expect(screen.getByRole('button', { name: 'Hide password' })).toHaveAttribute('aria-pressed', 'true')
  })
})

describe('permissions', () => {
  const me = meBody({ permissions: ['students:read', 'attendance:write'] })

  it('hasPermission / isPortalOnly', () => {
    expect(hasPermission(me, 'students:read')).toBe(true)
    expect(hasPermission(me, 'fees:write')).toBe(false)
    expect(hasPermission(me, ['fees:write', 'attendance:write'])).toBe(true)
    expect(hasPermission(null, 'students:read')).toBe(false)
    expect(isPortalOnly(meBody({ roles: ['guardian', 'student'] }))).toBe(true)
    expect(isPortalOnly(meBody({ roles: ['teacher', 'guardian'] }))).toBe(false)
  })

  it('requirePermission throws a redirect to the 403 page', () => {
    expect(() => requirePermission(me, 'students:read')).not.toThrow()
    try {
      requirePermission(me, 'fees:write')
      expect.unreachable()
    } catch (r) {
      expect(r).toMatchObject({ options: { to: '/forbidden' } })
    }
  })

  it('safeRedirect blocks other sites', () => {
    expect(safeRedirect('/students?page=2')).toBe('/students?page=2')
    for (const bad of [
      undefined,
      '',
      'https://evil.example',
      '//evil.example',
      '/\\evil.example',
      'javascript:alert(1)',
    ]) {
      expect(safeRedirect(bad)).toBe('/')
    }
  })

  it('<Can> shows children only with the permission', () => {
    setAccessToken(tokenBody())
    const queryClient = createQueryClient()
    queryClient.setQueryData(authKeys.me(), me)
    render(
      <QueryClientProvider client={queryClient}>
        <Can permission="students:read">
          <button>Open students</button>
        </Can>
        <Can permission="fees:write" fallback={<span>No fees access</span>}>
          <button>Collect fee</button>
        </Can>
      </QueryClientProvider>,
    )
    expect(screen.getByRole('button', { name: 'Open students' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Collect fee' })).not.toBeInTheDocument()
    expect(screen.getByText('No fees access')).toBeInTheDocument()
  })
})
