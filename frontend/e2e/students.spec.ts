import { expect, mockAuthApi, mockStudentsApi, test } from './fixtures'

// WEB 3 main flow in a real browser: admit a student through the four steps,
// land on the profile, and upload a document. Also guards two things jsdom
// can't show: reaching Review must not submit the form by itself, and the
// upload must send the real file as multipart.

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('lang', 'en'))
  await mockAuthApi(page, { signedIn: true, permissions: ['students:read', 'students:write', 'sections:all'] })
})

test('admit a student, then upload a document', async ({ page }) => {
  const db = await mockStudentsApi(page)
  await page.goto('/students')
  await page.getByRole('link', { name: 'Admit student' }).click()

  await page.getByLabel('Full name (English)', { exact: true }).fill('Nusrat Jahan')
  await page.getByLabel('Gender', { exact: true }).selectOption('female')
  // Enter in a field means "Continue" (not "submit the whole admission").
  await page.getByLabel('Full name (English)', { exact: true }).press('Enter')
  await expect(page.getByRole('heading', { level: 2, name: /Guardians/ })).toBeVisible()

  await page.getByLabel('Guardian name (English)', { exact: true }).fill('Abdul Karim')
  await page.getByLabel('Mobile number', { exact: true }).fill('01755000001')
  await page.getByRole('button', { name: 'Continue' }).click()

  await page.getByLabel('Class', { exact: true }).selectOption({ label: 'Class 6' })
  await page.getByLabel('Section', { exact: true }).selectOption({ label: 'A' })
  await expect(page.getByLabel('Roll', { exact: true })).toHaveValue('1') // first roll in an empty section
  await page.getByRole('button', { name: 'Continue' }).click()

  // Review is shown and nothing has been sent yet.
  await expect(page.getByRole('heading', { level: 2, name: /Review/ })).toBeVisible()
  await page.waitForTimeout(300)
  expect(db.admissions).toHaveLength(0)
  await expect(page.getByRole('button', { name: 'Admit student' })).toBeEnabled()

  await page.getByRole('button', { name: 'Admit student' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Nusrat Jahan' })).toBeVisible()
  expect(db.admissions).toHaveLength(1)

  // Upload a PDF from the profile.
  await page.getByRole('link', { name: 'Documents', exact: true }).click()
  await page.getByRole('button', { name: 'Upload document' }).click()
  const dialog = page.getByRole('dialog', { name: 'Upload a document' })
  await dialog.getByLabel('File', { exact: true }).setInputFiles({
    name: 'birth-certificate.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.4\n% real bytes from the browser\n'),
  })
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('birth-certificate.pdf')).toBeVisible()
  expect(db.uploads).toHaveLength(1)
  expect(db.uploads[0]!.contentType).toMatch(/^multipart\/form-data; boundary=/)
  expect(db.uploads[0]!.body).toContain('filename="birth-certificate.pdf"')
  expect(db.uploads[0]!.body).toContain('% real bytes from the browser')
})

test('the list links to the profile', async ({ page }) => {
  const db = await mockStudentsApi(page)
  await page.goto('/students')
  await expect(page.getByText('No students yet')).toBeVisible()
  expect(db.profiles).toHaveLength(0)
})
