import { expect, mockAuthApi, test } from './fixtures'

// The app shell: Bangla by default, the language and theme switches work and
// are remembered, every layout renders, unknown URLs show the 404 page.

test('dashboard shell: Bangla by default, switch to English, theme is remembered', async ({ page, isMobile }) => {
  await mockAuthApi(page, { signedIn: true })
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

test('portal layout and the 404 page', async ({ page, isMobile }) => {
  await mockAuthApi(page, { signedIn: true, roles: ['guardian'], permissions: [] })
  await page.addInitScript(() => localStorage.setItem('lang', 'en'))

  await page.goto('/portal')
  await expect(page.getByRole('heading', { level: 1, name: 'Portal' })).toBeVisible()
  // Phones get the bottom bar; wider screens the sidebar instead.
  const bottom = page.getByRole('navigation', { name: 'Portal navigation' })
  if (isMobile) {
    await expect(bottom.getByRole('link', { name: 'Home' })).toHaveAttribute('aria-current', 'page')
  } else {
    await expect(bottom).toBeHidden()
    const side = page.getByRole('navigation', { name: 'Main navigation' })
    await expect(side.getByRole('link', { name: 'Home' })).toHaveAttribute('aria-current', 'page')
  }

  await page.goto('/no-such-page')
  await expect(page.getByText('Page not found')).toBeVisible()
})

test('no horizontal scroll at 360px', async ({ page }) => {
  await mockAuthApi(page, { signedIn: true })
  await page.setViewportSize({ width: 360, height: 740 })
  for (const path of ['/', '/login', '/forgot-password', '/account/password']) {
    await page.goto(path)
    await page.locator('h1').first().waitFor()
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    expect(overflow, path).toBeLessThanOrEqual(0)
  }
})
