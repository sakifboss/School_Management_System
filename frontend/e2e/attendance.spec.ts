import { expect, mockAttendanceApi, mockAuthApi, test } from './fixtures'

// WEB 5 main flow in a real browser: open today's register (everyone starts
// present), tap and type statuses, save from the sticky bar, then see the
// day in the daily report. "Today" is fixed to 10 Mar 2026 in Dhaka.

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-03-10T06:00:00Z'))
  await page.addInitScript(() => localStorage.setItem('lang', 'en'))
  await mockAuthApi(page, {
    signedIn: true,
    permissions: ['attendance:read', 'attendance:write', 'attendance:edit_past', 'academics:read', 'sections:all'],
  })
})

test('mark a register with taps and keys, save, see the daily report', async ({ page }) => {
  const db = await mockAttendanceApi(page)
  await page.goto('/attendance')
  await expect(page.getByRole('heading', { name: 'Class 6 · A · 10 Mar 2026' })).toBeVisible()
  const status = (name: string) => page.getByRole('button', { name: new RegExp(`^${name}: `) })
  await expect(status('Rafiq Islam')).toHaveText('Present')

  // Tap: present -> absent.
  await status('Ayesha Siddika').click()
  await expect(status('Ayesha Siddika')).toHaveText('Absent')
  // Keys: L on Tanvir sets late.
  await status('Tanvir Ahmed').focus()
  await page.keyboard.press('l')
  await expect(status('Tanvir Ahmed')).toHaveText('Late')
  await page.getByLabel('Remarks for Ayesha Siddika').fill('fever')

  const bar = page.getByRole('region', { name: 'Attendance totals' })
  await expect(bar).toContainText('Present 1')
  await expect(bar).toContainText('Absent 1')
  await expect(bar).toContainText('Late 1')
  await expect(bar).toContainText('2 unsaved change(s)')

  await bar.getByRole('button', { name: 'Save attendance' }).click()
  await expect(page.getByText('Attendance saved for Class 6 · A, 10 Mar 2026.')).toBeVisible()
  await expect(bar).toContainText('All saved')
  await expect(page.getByText('3 marked · 66.67% attendance')).toBeVisible()
  expect(db.puts).toEqual([
    {
      date: '2026-03-10',
      records: [
        { enrollment_id: 'e-1', status: 'present' },
        { enrollment_id: 'e-2', status: 'absent', remarks: 'fever' },
        { enrollment_id: 'e-3', status: 'late' },
      ],
    },
  ])

  // Saved, so leaving doesn't ask.
  await page.getByRole('link', { name: 'Daily report' }).click()
  const row = page.getByRole('row', { name: /Class 6 · A/ })
  await expect(row).toContainText('66.67%')
  await row.getByRole('link', { name: 'Class 6 · A' }).click()
  await expect(status('Ayesha Siddika')).toHaveText('Absent')
})
