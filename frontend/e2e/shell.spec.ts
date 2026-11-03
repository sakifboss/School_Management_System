import { expect, test as base } from '@playwright/test'

// WEB 0 main flow: the app shell loads in Bangla by default, the language
// and theme switches work and are remembered, every layout renders, and
// unknown URLs show the 404 page. No API calls yet (login is WEB 1).

// An automatic fixture: every test fails if the page logs an uncaught error
// or a console.error (e.g. a React warning).
const test = base.extend<{ noConsoleErrors: void }>({
  noConsoleErrors: [
    async ({ page }, use) => {
      const errors: string[] = []
      page.on('pageerror', (e) => errors.push(e.message))
      page.on('console', (m) => {
        if (m.type() === 'error') errors.push(m.text())
      })
      await use()
      expect(errors).toEqual([])
    },
    { auto: true },
  ],
})

test('dashboard shell: Bangla by default, switch to English, theme is remembered', async ({ page, isMobile }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1, name: 'ড্যাশবোর্ড' })).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('lang', 'bn')

  await page.getByRole('button', { name: 'ভাষা' }).click()
  await page.getByRole('menuitemradio', { name: 'English' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')

  await page.getByRole('button', { name: 'Theme' }).click()
  await page.getByRole('menuitemradio', { name: 'Dark' }).click()
  await expect(page.locator('html')).toHaveClass(/dark/)

  await page.reload()
  await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible()
  await expect(page.locator('html')).toHaveClass(/dark/)

  // On phones the sidebar is a sheet opened by the trigger.
  await page.getByRole('button', { name: 'Toggle sidebar' }).first().click()
  const nav = page.getByRole('navigation', { name: 'Main navigation' })
  await expect(nav.getByRole('link', { name: 'Dashboard' })).toBeVisible()
  await expect(nav.getByRole('link', { name: 'Dashboard' })).toHaveAttribute('aria-current', 'page')
  if (isMobile) await expect(page.getByRole('dialog', { name: 'Sidebar' })).toBeVisible()
})

test('auth and portal layouts, and the 404 page', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('lang', 'en'))

  await page.goto('/login')
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()

  await page.goto('/portal')
  await expect(page.getByRole('heading', { level: 1, name: 'Portal' })).toBeVisible()
  const bottom = page.getByRole('navigation', { name: 'Portal navigation' })
  await expect(bottom.getByRole('link', { name: 'Home' })).toHaveAttribute('aria-current', 'page')

  await page.goto('/no-such-page')
  await expect(page.getByText('Page not found')).toBeVisible()
  await page.getByRole('link', { name: 'Go to the dashboard' }).click()
  await expect(page).toHaveURL(/\/$/)
})

test('no horizontal scroll at 360px', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  for (const path of ['/', '/login', '/portal']) {
    await page.goto(path)
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    expect(overflow, path).toBeLessThanOrEqual(0)
  }
})
