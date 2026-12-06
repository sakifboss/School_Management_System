import { expect, mockAuthApi, mockTeacherApi, PNG_1PX, test } from './fixtures'

// Teacher T1 main flow in a real browser: the teacher dashboard with the next
// class, My profile (edit contact details, upload a photo) and My classes.

const TEACHER = [
  'academics:read',
  'attendance:read',
  'attendance:write',
  'events:read',
  'exams:read',
  'marks:write',
  'notices:read',
  'students:read',
  'timetable:read',
]

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-03-10T06:00:00Z'))
  await page.addInitScript(() => localStorage.setItem('lang', 'en'))
  await mockAuthApi(page, { signedIn: true, roles: ['teacher'], permissions: TEACHER })
})

test('teacher dashboard, edit my profile with a photo, then my classes', async ({ page, isMobile }) => {
  const { db } = await mockTeacherApi(page)
  // On phones the sidebar is a sheet: open it before choosing a link.
  const nav = page.getByRole('navigation', { name: 'Main navigation' })
  const go = async (name: string) => {
    if (isMobile) await page.getByRole('button', { name: 'Toggle sidebar' }).first().click()
    await nav.getByRole('link', { name }).click()
  }
  await page.goto('/')

  // Dashboard: welcome card and today's routine with the next class.
  await expect(page.getByText('Welcome, Karim Hossain')).toBeVisible()
  const routine = page.getByRole('region', { name: "Today's classes" })
  await expect(routine.locator('[aria-current="time"]')).toContainText('13:00–13:45')
  await expect(routine.locator('[aria-current="time"]')).toContainText('Next')

  // The Teacher panel menu: own work only, no fees, staff or academic settings.
  if (isMobile) await page.getByRole('button', { name: 'Toggle sidebar' }).first().click()
  await expect(nav.getByRole('link', { name: 'My classes' })).toBeVisible()
  await expect(nav.getByRole('link', { name: 'Fees' })).toHaveCount(0)
  await expect(nav.getByRole('link', { name: 'Academic settings' })).toHaveCount(0)

  // My profile: change the phone and add a photo.
  await nav.getByRole('link', { name: 'My profile' }).click()
  await expect(page.getByRole('heading', { name: 'Karim Hossain' })).toBeVisible()
  await page.getByLabel('Phone').fill('01811111111')
  await page.getByLabel('Address').fill('Mirpur 10, Dhaka')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.locator('[data-sonner-toast]', { hasText: 'Your profile was saved.' })).toBeVisible()
  expect(db.puts).toEqual([{ phone: '01811111111', address: 'Mirpur 10, Dhaka', qualification: 'B.Sc.' }])

  await page.getByLabel('Choose a photo').setInputFiles({ name: 'me.png', mimeType: 'image/png', buffer: PNG_1PX })
  await expect(page.locator('[data-sonner-toast]', { hasText: 'Photo saved.' })).toBeVisible()
  await expect(page.getByRole('img', { name: 'Karim Hossain' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Change photo' })).toBeVisible()

  // My classes: the class-teacher section first, with shortcuts.
  await go('My classes')
  const cards = page.getByRole('list', { name: 'My classes' }).locator('> li')
  await expect(cards).toHaveCount(2)
  await expect(cards.nth(0)).toContainText('Class 6 · B')
  await expect(cards.nth(0)).toContainText('Class teacher')
  await expect(cards.nth(1)).toContainText('Mathematics')
  await expect(cards.nth(1)).toContainText('32 students')
  await cards.nth(1).getByRole('link', { name: 'Routine, Class 6 · A' }).click()
  await expect(page).toHaveURL(/\/timetable\?section_id=/)
})
