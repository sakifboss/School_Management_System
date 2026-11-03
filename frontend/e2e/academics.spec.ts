import { expect, mockAcademicsApi, mockAuthApi, test } from './fixtures'

// WEB 2 main flow: an admin sets up a year, a class with a section, and the
// class's subjects (with its optional subject), using only the browser UI.

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('lang', 'en'))
})

test('set up a year, a class with a section, and its subjects', async ({ page }) => {
  await mockAuthApi(page, { signedIn: true, permissions: ['academics:read', 'academics:write'] })
  const db = await mockAcademicsApi(page)
  await page.goto('/academics')
  await expect(page).toHaveURL(/\/academics\/years$/)

  // Year: create it, then make it the active one.
  await page.getByRole('button', { name: 'Add academic year' }).click()
  const yd = page.getByRole('dialog', { name: 'Add academic year' })
  await yd.getByLabel('Name').fill('2026')
  await yd.getByLabel('Start date').fill('2026-01-01')
  await yd.getByLabel('End date').fill('2026-12-31')
  await yd.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('cell', { name: '2026', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Actions: 2026' }).click()
  await page.getByRole('menuitem', { name: 'Set as active' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Set as active' }).click()
  await expect(page.getByRole('row', { name: /2026/ }).getByText('Active', { exact: true })).toBeVisible()

  // Class and section.
  await page.getByRole('link', { name: 'Classes & sections' }).click()
  await page.getByRole('button', { name: 'Add class' }).click()
  const cd = page.getByRole('dialog', { name: 'Add class' })
  await cd.getByLabel('Class name').fill('Class 6')
  await cd.getByLabel('Level').fill('6')
  await cd.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('heading', { level: 2, name: 'Class 6' })).toBeVisible()
  await page.getByRole('button', { name: 'Add section: Class 6' }).click()
  const sd = page.getByRole('dialog', { name: 'Add section: Class 6' })
  await sd.getByLabel('Section name').fill('A')
  await sd.getByLabel('Capacity').fill('40')
  await sd.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('40 seats')).toBeVisible()

  // The class's subjects, keyboard only inside the grid.
  await page.getByRole('link', { name: 'Class subjects', exact: true }).click()
  await page.getByRole('checkbox', { name: 'Class 6 studies Bangla' }).focus()
  await page.keyboard.press('Space')
  await page.keyboard.press('ArrowDown')
  await expect(page.getByRole('checkbox', { name: 'Class 6 studies Mathematics' })).toBeFocused()
  await page.keyboard.press('Space')
  await page.keyboard.press('o')
  await page.getByRole('button', { name: 'Save changes' }).click()
  await expect(page.getByText('Saved subjects for 1 class(es).')).toBeVisible()
  expect(db.puts).toEqual([
    {
      subjects: [
        { subject_id: db.subjects[0]!.id, is_optional: false },
        { subject_id: db.subjects[1]!.id, is_optional: true },
      ],
    },
  ])
})

test('read-only users see the pages without edit buttons', async ({ page }) => {
  await mockAuthApi(page, { signedIn: true, permissions: ['academics:read'] })
  await mockAcademicsApi(page)
  await page.goto('/academics/years')
  await expect(page.getByRole('heading', { level: 1, name: 'Academic settings' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Add academic year' })).toHaveCount(0)
})
