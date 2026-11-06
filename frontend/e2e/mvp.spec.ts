import {
  expect,
  mockAttendanceApi,
  mockAuthApi,
  mockDashboardAndNoticesApi,
  mockExamsApi,
  mockFeesApi,
  test,
} from './fixtures'

// WEB 8: the whole MVP in one walk, as a school admin on 10 Mar 2026:
// sign in, dashboard, publish a notice, mark today's attendance, enter marks
// and publish results, collect a fee and get the receipt, sign out.
// Each module's fake answers its own endpoints (Playwright tries the last
// registered route first and falls back to the earlier ones).

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-03-10T06:00:00Z'))
  await page.addInitScript(() => localStorage.setItem('lang', 'en'))
})

test('the MVP flow: notice, attendance, marks and results, fees', async ({ page, isMobile }) => {
  await mockAuthApi(page, {
    permissions: [
      'dashboard:admin',
      'notices:read',
      'notices:write',
      'students:read',
      'academics:read',
      'sections:all',
      'attendance:read',
      'attendance:write',
      'attendance:edit_past',
      'exams:read',
      'exams:write',
      'marks:write',
      'exams:publish',
      'fees:read',
      'fees:write',
      'payments:write',
      'fees:waive',
    ],
  })
  const attendance = await mockAttendanceApi(page)
  const exams = await mockExamsApi(page)
  const fees = await mockFeesApi(page)
  const board = await mockDashboardAndNoticesApi(page)

  // 1. Sign in lands on the admin dashboard.
  await page.goto('/')
  await page.getByLabel('Email').fill('admin@dms.edu.bd')
  await page.getByLabel('Password', { exact: true }).fill('Admin@12345')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible()
  await expect(page.getByText('0 of 1 sections marked')).toBeVisible()
  await expect(page.getByText('৳3,300.00')).toBeVisible() // outstanding dues

  // 2. A notice for everyone, then it is on the dashboard.
  // The sidebar; on phones it is a sheet opened from the top bar first.
  const go = async (name: string) => {
    if (isMobile) await page.getByRole('button', { name: 'Toggle sidebar' }).first().click()
    await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name }).click()
  }
  await go('Notices')
  await page.getByRole('button', { name: 'New notice' }).click()
  const dialog = page.getByRole('dialog', { name: 'New notice' })
  await dialog.getByLabel('Title').fill('Parents meeting')
  await dialog.getByLabel('Text').fill('Saturday 10 am in the school hall.')
  await dialog.getByRole('button', { name: 'Publish' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Parents meeting' })).toBeVisible()
  expect(board.posts).toHaveLength(1)
  await go('Dashboard')
  await expect(page.getByRole('link', { name: 'Parents meeting' })).toBeVisible()

  // 3. Attendance for today: everyone present except Ayesha.
  await go('Attendance')
  await page.getByRole('button', { name: /^Ayesha Siddika: / }).click()
  await page.getByRole('region', { name: 'Attendance totals' }).getByRole('button', { name: 'Save attendance' }).click()
  await expect(page.getByText('Attendance saved for Class 6 · A, 10 Mar 2026.')).toBeVisible()
  expect(attendance.puts).toHaveLength(1)

  // 4. Marks with the keyboard (each row saves alone), then publish.
  await page.goto('/exams/ex-1/marks')
  await page.getByRole('textbox', { name: 'CQ of 70, Rafiq Islam' }).click()
  await page.keyboard.type('60')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.type('25')
  await page.keyboard.press('Enter')
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.type('40')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.type('20')
  await page.keyboard.press('Enter') // the last row saves on Enter
  await expect(page.getByText('2 of 2 entered')).toBeVisible()
  expect(exams.puts).toHaveLength(2)
  await page.getByRole('link', { name: 'Half Yearly' }).click()
  await page.getByRole('button', { name: 'Publish results' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Publish' }).click()
  await expect(page.getByRole('table', { name: 'Merit list, Class 6 · A' })).toContainText('4.25')

  // 5. Fees at the counter: search, pay the oldest due in full, receipt.
  await go('Fees')
  await page.getByLabel('Student', { exact: true }).fill('ayesha')
  await page.getByRole('link', { name: /Ayesha Siddika/ }).click()
  await page.getByRole('button', { name: 'Collect ৳2,100.00' }).click()
  await expect(page.getByRole('heading', { name: 'Payment received' })).toBeFocused()
  expect(fees.posts).toEqual([
    { invoice_id: '00000000-0000-4000-8000-00000000f001', amount_poisha: 210000, method: 'cash' },
  ])
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download receipt (PDF)' }).click()
  expect((await download).suggestedFilename()).toBe('receipt-RCP-2026-000002.pdf')

  // 6. Sign out.
  await page.getByRole('button', { name: 'Account menu' }).click()
  await page.getByRole('menuitem', { name: 'Sign out' }).click()
  await expect(page).toHaveURL(/\/login/)
})
