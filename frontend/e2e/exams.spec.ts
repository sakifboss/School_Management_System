import { expect, mockAuthApi, mockExamsApi, test } from './fixtures'

// WEB 6 main flow in a real browser: type marks like a spreadsheet (Enter and
// arrows), see the inline checks, let each row save on its own, then publish
// and read the merit list the API ranked.

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('lang', 'en'))
  await mockAuthApi(page, {
    signedIn: true,
    permissions: ['exams:read', 'exams:write', 'marks:write', 'exams:publish', 'academics:read', 'sections:all'],
  })
})

test('enter marks with the keyboard, autosave per row, publish, see the merit list', async ({ page }) => {
  const db = await mockExamsApi(page)
  await page.goto('/exams/ex-1/marks')
  await expect(page.getByRole('heading', { name: '101 · Bangla 1st Paper — Class 6 · A' })).toBeVisible()
  const cell = (part: string, full: number, name: string) =>
    page.getByRole('textbox', { name: `${part} of ${full}, ${name}` })

  await cell('CQ', 70, 'Rafiq Islam').click()
  await page.keyboard.type('60')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.type('25')
  await page.keyboard.press('Enter') // down to Ayesha's MCQ; Rafiq's row saves
  await expect(cell('MCQ', 30, 'Ayesha Siddika')).toBeFocused()
  await expect(page.getByRole('row', { name: /Rafiq Islam/ })).toContainText('Saved')

  await page.keyboard.type('35')
  await expect(page.getByRole('row', { name: /Ayesha Siddika/ })).toContainText('Max 30')
  await page.keyboard.press('Escape')
  await page.keyboard.type('8') // below the MCQ pass marks (10): red, but valid
  await expect(cell('MCQ', 30, 'Ayesha Siddika')).toHaveAttribute('data-below-pass', 'true')
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.type('40')
  await page.keyboard.press('Enter') // last row: Enter saves it
  await expect(page.getByRole('row', { name: /Ayesha Siddika/ })).toContainText('Saved')
  await expect(page.getByText('2 of 2 entered')).toBeVisible()
  expect(db.puts).toEqual([
    {
      subject: '00000000-0000-4000-8000-000000000101',
      rows: [{ enrollment_id: 'e-1', cq: 60, mcq: 25, practical: null, is_absent: false }],
    },
    {
      subject: '00000000-0000-4000-8000-000000000101',
      rows: [{ enrollment_id: 'e-2', cq: 40, mcq: 8, practical: null, is_absent: false }],
    },
  ])

  // Next subject: only a CQ column.
  await page.getByLabel('Subject').selectOption({ label: '107 · English 1st Paper' })
  await cell('CQ', 100, 'Rafiq Islam').click()
  await page.keyboard.type('80')
  await page.keyboard.press('Enter')
  await page.getByRole('checkbox', { name: 'Absent: Ayesha Siddika' }).check()
  await page.getByRole('heading', { name: /English 1st Paper/ }).click() // leave the row
  await expect(page.getByRole('row', { name: /Ayesha Siddika/ })).toContainText('Saved')
  expect(db.puts.at(-1)).toEqual({
    subject: '00000000-0000-4000-8000-000000000107',
    rows: [{ enrollment_id: 'e-2', cq: null, mcq: null, practical: null, is_absent: true }],
  })

  await page.getByRole('link', { name: 'Half Yearly' }).click()
  await page.getByRole('button', { name: 'Publish results' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Publish' }).click()
  await expect(page.getByText('Results published: 2 students, 1 passed, 1 failed.')).toBeVisible()
  const merit = page.getByRole('table', { name: 'Merit list, Class 6 · A' })
  await expect(merit.getByRole('row').nth(1)).toContainText('Rafiq Islam')
  await expect(merit.getByRole('row').nth(1)).toContainText('4.25')
  await expect(merit.getByRole('row').nth(2)).toContainText('Failed in 1')
})
