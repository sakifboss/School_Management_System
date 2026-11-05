import { expect, mockAuthApi, mockStaffApi, test } from './fixtures'

// WEB 4 main flow in a real browser: add a teacher, give them Mathematics in
// Class 6 · A on the assignment grid (real <select>s, the sticky save bar and
// the leave-page guard), then see it on their profile.

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('lang', 'en'))
  await mockAuthApi(page, { signedIn: true, permissions: ['staff:read', 'staff:write', 'academics:read'] })
})

test('add a teacher, assign a subject, see it on the profile', async ({ page }) => {
  const db = await mockStaffApi(page)
  await page.goto('/staff')
  await expect(page.getByText('No staff yet')).toBeVisible()

  await page.getByRole('button', { name: 'Add staff' }).click()
  const dialog = page.getByRole('dialog', { name: 'Add a staff member' })
  await dialog.getByLabel('Full name (English)', { exact: true }).fill('Shirin Akter')
  await dialog.getByLabel('Employee ID', { exact: true }).fill('T-004')
  await dialog.getByLabel('Gender', { exact: true }).selectOption('female')
  await dialog.getByRole('button', { name: 'Add staff' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Shirin Akter' })).toBeVisible()
  await expect(page.getByText('No subjects assigned this year.')).toBeVisible()

  // To the grid through the tabs.
  await page.getByRole('link', { name: 'All staff' }).click()
  await page.getByRole('link', { name: 'Teaching assignments' }).click()
  const math6a = page.getByRole('combobox', { name: 'Mathematics teacher, Class 6 · A' })
  await math6a.selectOption({ label: 'Shirin Akter (T-004)' })
  const bar = page.getByRole('region', { name: 'You have unsaved changes.' })
  await expect(bar).toContainText('(1)')

  // Leaving with unsaved changes asks first; Cancel keeps the edit.
  await page.getByRole('link', { name: 'Class teachers' }).click()
  const confirm = page.getByRole('alertdialog', { name: 'You have unsaved changes.' })
  await confirm.getByRole('button', { name: 'Cancel' }).click()
  await expect(page).toHaveURL(/\/staff\/assignments/)
  await expect(math6a).toHaveValue('st-1')

  await bar.getByRole('button', { name: 'Save changes' }).click()
  await expect(page.getByText('Saved teachers for 1 section(s).')).toBeVisible()
  await expect(bar).toBeHidden()
  expect(db.puts).toEqual([
    {
      sectionId: 's-6a',
      items: [
        { subject_id: 'sub-101', staff_id: null },
        { subject_id: 'sub-109', staff_id: 'st-1' },
      ],
    },
  ])

  // The profile now lists it.
  await page.getByRole('link', { name: 'Staff', exact: true }).first().click()
  await page.getByRole('link', { name: 'Shirin Akter' }).click()
  const teaching = page.getByRole('table', { name: 'Teaches this year' })
  await expect(teaching.getByRole('row').nth(1)).toHaveText(/Class 6 · A\s*109\s*Mathematics/)
})
