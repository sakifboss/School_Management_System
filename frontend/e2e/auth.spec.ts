import { expect, mockAuthApi, test } from './fixtures'

// WEB 1 main flow: a signed-out visitor is sent to sign in, a wrong
// password is explained, signing in returns to the page they wanted, a
// reload keeps the session (refresh cookie), and signing out ends it.

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('lang', 'en'))
})

test('sign in, reload, sign out', async ({ page }) => {
  const api = await mockAuthApi(page)

  await page.goto('/account/password')
  await expect(page).toHaveURL(/\/login\?redirect=%2Faccount%2Fpassword$/)

  await page.getByLabel('Email').fill('admin@dms.edu.bd')
  await page.getByLabel('Password', { exact: true }).fill('wrong')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('alert')).toHaveText('Email or password is incorrect.')

  await page.getByLabel('Password', { exact: true }).fill('Admin@12345')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page).toHaveURL(/\/account\/password$/)
  await expect(page.getByRole('heading', { level: 1, name: 'Change password' })).toBeVisible()

  // The access token is only in memory; a reload gets a new one from the cookie.
  const before = api.refreshCalls
  await page.reload()
  await expect(page.getByRole('heading', { level: 1, name: 'Change password' })).toBeVisible()
  expect(api.refreshCalls).toBe(before + 1)

  await page.getByRole('button', { name: 'Account menu' }).click()
  await expect(page.getByRole('menu')).toContainText('Rahim Uddin')
  await page.getByRole('menuitem', { name: 'Sign out' }).click()
  await expect(page).toHaveURL(/\/login/)
  await expect(page.getByText('You have been signed out.')).toBeVisible()

  // The session is really gone: protected pages send you back to sign in.
  await page.goto('/')
  await expect(page).toHaveURL(/\/login\?redirect=%2F$/)
})

test('the token never touches localStorage or sessionStorage', async ({ page }) => {
  await mockAuthApi(page, { signedIn: true })
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible()
  const stored = await page.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }))
  expect(stored).not.toContain('e2e-token')
})

test('keyboard only: tab through the form and submit with Enter', async ({ page }) => {
  await mockAuthApi(page)
  await page.goto('/login')
  await expect(page.getByLabel('Email')).toBeFocused() // autofocus
  await page.keyboard.type('admin@dms.edu.bd')
  // Checkpoints: typed text must not be lost to a re-render.
  await expect(page.getByLabel('Email')).toHaveValue('admin@dms.edu.bd')
  await page.keyboard.press('Tab')
  await expect(page.getByLabel('Password', { exact: true })).toBeFocused()
  await page.keyboard.type('Admin@12345')
  await expect(page.getByLabel('Password', { exact: true })).toHaveValue('Admin@12345')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible()
})
