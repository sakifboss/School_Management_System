import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { apiUrl, server } from '@/test/msw'
import { meBody, renderApp, sessionHandlers } from '@/test/render-app'
import { fakeStudentsApi, STUDENTS_ADMIN } from '@/test/students-fake'

const header = 'full_name,gender,class,section,roll,guardian_name,guardian_phone'
const csv = (...rows: string[]) => new File([[header, ...rows].join('\n')], 'students.csv', { type: 'text/csv' })

function setup() {
  sessionHandlers({ signedIn: true, me: meBody({ permissions: STUDENTS_ADMIN }) })
  return fakeStudentsApi()
}

describe('CSV import', () => {
  const saved: string[] = []
  beforeEach(() => {
    saved.length = 0
    URL.createObjectURL = vi.fn(() => 'blob:fake')
    URL.revokeObjectURL = vi.fn()
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      saved.push(this.download)
    })
  })
  afterEach(() => vi.restoreAllMocks())

  it('downloads the template', async () => {
    setup()
    renderApp('/students/import')
    await userEvent.click(await screen.findByRole('button', { name: 'Download template' }))
    await waitFor(() => expect(saved).toEqual(['students-import-template.csv']))
  })

  it('checks first, lists row errors, and imports only a valid file', async () => {
    const fake = setup()
    const { router } = renderApp('/students/import')
    const file = await screen.findByLabelText('CSV file')

    await userEvent.click(screen.getByRole('button', { name: 'Check file' }))
    expect(await screen.findByText('Choose a CSV file.')).toBeInTheDocument()

    await userEvent.upload(
      file,
      csv('Rafi,male,Class 6,A,7,Karim,01711000077', 'Tumpa,BAD,Class 6,A,8,Rahim,01711000078'),
    )
    await userEvent.click(screen.getByRole('button', { name: 'Check file' }))
    expect(await screen.findByText('2 rows, 1 with problems')).toBeInTheDocument()
    const errors = screen.getByRole('table', { name: 'Fix these rows and check again' })
    expect(within(errors).getByRole('row', { name: /3 gender must be one of: male female other/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Import/ })).not.toBeInTheDocument()
    expect(fake.db.calls).toEqual(expect.arrayContaining(['POST import dry=true rows=2']))

    // A corrected file passes the check and can be imported.
    await userEvent.upload(
      file,
      csv('Rafi,male,Class 6,A,7,Karim,01711000077', 'Tumpa,female,Class 6,A,8,Rahim,01711000078'),
    )
    expect(screen.queryByText('2 rows, 1 with problems')).not.toBeInTheDocument() // a new file must be checked again
    await userEvent.click(screen.getByRole('button', { name: 'Check file' }))
    expect(await screen.findByText('Every row is valid. You can import now.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Import students (2)' }))

    await waitFor(() => expect(router.state.location.pathname).toBe('/students'))
    expect(await screen.findByText('Students imported: 2.')).toBeInTheDocument()
    expect(fake.db.calls).toContain('POST import dry=false rows=2')
  })

  it('shows the rows when the real import fails after a good check', async () => {
    setup()
    renderApp('/students/import')
    await userEvent.upload(await screen.findByLabelText('CSV file'), csv('Rafi,male,Class 6,A,7,Karim,01711000077'))
    await userEvent.click(screen.getByRole('button', { name: 'Check file' }))
    await screen.findByText('Every row is valid. You can import now.')
    // Someone took roll 7 in the meantime.
    server.use(
      http.post(apiUrl('/api/v1/students/import'), () =>
        HttpResponse.json(
          {
            error: {
              code: 'import_failed',
              message: 'x',
              details: {
                total_rows: 1,
                valid_rows: 0,
                rows: [{ row: 2, field: 'roll', message: 'roll 7 is already used in Class 6 A' }],
              },
            },
          },
          { status: 422 },
        ),
      ),
    )
    await userEvent.click(screen.getByRole('button', { name: 'Import students (1)' }))
    expect(await screen.findByText('The file has errors; nothing was imported.')).toBeInTheDocument()
    expect(screen.getByRole('row', { name: /2 roll roll 7 is already used/ })).toBeInTheDocument()
  })

  it('needs students:write', async () => {
    sessionHandlers({ signedIn: true, me: meBody({ permissions: ['students:read', 'sections:all'] }) })
    fakeStudentsApi()
    const { router } = renderApp('/students/import')
    expect(await screen.findByText("You don't have access")).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/forbidden')
  })
})
