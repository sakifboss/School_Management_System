import { expect, mockAuthApi, mockParentApi, test } from './fixtures'

// Parents panel P1 main flow in a real browser: the dashboard for the first
// child, switching to the second, then their attendance and routine from the menu.

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-03-15T05:00:00Z'))
  await page.addInitScript(() => localStorage.setItem('lang', 'en'))
  await mockAuthApi(page, {
    signedIn: true,
    roles: ['guardian'],
    permissions: ['events:read', 'portal:guardian', 'school:read'],
  })
})

test('parent dashboard, switch child, attendance and routine', async ({ page, isMobile }) => {
  const { ids } = await mockParentApi(page)
  const nav = page.getByRole('navigation', { name: 'Main navigation' })
  // On phones the sidebar is a sheet: open it before choosing a link.
  const go = async (name: string) => {
    if (isMobile) await page.getByRole('button', { name: 'Toggle sidebar' }).first().click()
    await nav.getByRole('link', { name }).click()
  }

  // A guardian lands on the portal from "/".
  await page.goto('/')
  await expect(page).toHaveURL(/\/portal$/)
  await expect(page.getByRole('heading', { name: 'Welcome, Jamal Islam' })).toBeVisible()
  await expect(page.getByRole('heading', { level: 2, name: 'Rafiq Islam' })).toBeVisible()
  await expect(page.getByText('Today: Present')).toBeVisible()
  await expect(page.getByRole('img', { name: 'Rafiq Islam' }).first()).toBeVisible()

  // Switch to Sumaiya: the URL keeps the choice.
  await page
    .getByRole('group', { name: 'Choose a child' })
    .getByRole('button', { name: /Sumaiya Islam/ })
    .click()
  await expect(page).toHaveURL(new RegExp(`student=${ids.sumaiya}`))
  await expect(page.getByRole('heading', { level: 2, name: 'Sumaiya Islam' })).toBeVisible()
  await expect(page.getByText('Today: Absent')).toBeVisible()

  // Phones also have the bottom bar.
  if (isMobile) await expect(page.getByRole('navigation', { name: 'Portal navigation' })).toBeVisible()

  // Attendance from the menu: the month calendar with the absent day.
  await go('Attendance')
  await expect(page.getByRole('heading', { level: 1, name: 'Attendance' })).toBeVisible()
  await expect(page.getByLabel('2 Mar 2026: Absent')).toBeVisible()
  await expect(page.getByText('Fever')).toBeVisible()

  // Class routine: the next class today.
  await go('Class routine')
  await expect(page.getByText(/Next class: today at 11:30 · Mathematics/)).toBeVisible()
})

test('no horizontal scroll at 360px on the parent pages', async ({ page }) => {
  await mockParentApi(page)
  await page.setViewportSize({ width: 360, height: 740 })
  for (const path of ['/portal', '/portal/children', '/portal/attendance', '/portal/routine', '/portal/profile']) {
    await page.goto(path)
    await page.locator('h1').first().waitFor()
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    expect(overflow, path).toBeLessThanOrEqual(0)
  }
})
