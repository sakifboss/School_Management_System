import { createColumnHelper } from '@tanstack/react-table'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'

import i18n from '@/lib/i18n'

import { ConfirmDialog } from './confirm-dialog'
import { DataTable } from './data-table'
import { DateText } from './date-text'
import { MoneyText } from './money-text'

type Student = { id: string; name: string; roll: number }
const col = createColumnHelper<Student>()
const columns = [col.accessor('roll', { header: 'Roll' }), col.accessor('name', { header: 'Name' })]
const rows: Student[] = [
  { id: 'a', name: 'Asif', roll: 1 },
  { id: 'b', name: 'Bina', roll: 2 },
]

function table(props: Partial<Parameters<typeof DataTable<Student>>[0]> = {}) {
  const onPageChange = vi.fn()
  render(
    <DataTable<Student>
      label="Students"
      columns={columns}
      data={rows}
      page={1}
      pageSize={20}
      total={45}
      onPageChange={onPageChange}
      getRowId={(r) => r.id}
      {...props}
    />,
  )
  return { onPageChange }
}

describe('DataTable', () => {
  it('renders the rows with column headers', () => {
    table()
    const grid = screen.getByRole('table', { name: 'Students' })
    expect(
      within(grid)
        .getAllByRole('columnheader')
        .map((h) => h.textContent),
    ).toEqual(['Roll', 'Name'])
    expect(within(grid).getByRole('cell', { name: 'Bina' })).toBeInTheDocument()
    expect(screen.getByText('45 total')).toBeInTheDocument()
    expect(screen.getByText('Page 1 of 3')).toBeInTheDocument()
  })

  it('shows skeleton rows while loading', () => {
    table({ data: undefined })
    expect(screen.getByRole('table')).toHaveAttribute('aria-busy', 'true')
    expect(screen.getAllByTestId('skeleton-row')).toHaveLength(5)
  })

  it('marks stale rows while the next page loads', () => {
    table({ isRefreshing: true })
    expect(screen.getByRole('table')).toHaveAttribute('aria-busy', 'true')
    expect(screen.getByRole('cell', { name: 'Bina' })).toBeInTheDocument()
  })

  it('shows the empty state', () => {
    table({ data: [], total: 0 })
    expect(screen.getByText('No results')).toBeInTheDocument()
    expect(screen.getByText('Page 1 of 1')).toBeInTheDocument()
  })

  it('shows the error state with a working retry', async () => {
    const onRetry = vi.fn()
    table({ error: new Error('boom'), onRetry })
    expect(screen.getByRole('alert')).toHaveTextContent('Something went wrong')
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(onRetry).toHaveBeenCalledOnce()
  })

  it('pages with the buttons and disables them at the ends', async () => {
    const { onPageChange } = table({ page: 1 })
    expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled()
    await userEvent.click(screen.getByRole('button', { name: 'Next' }))
    expect(onPageChange).toHaveBeenCalledWith(2)
  })

  it('disables Next on the last page and changes page size', async () => {
    const onPageSizeChange = vi.fn()
    table({ page: 3, onPageSizeChange })
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled()
    await userEvent.selectOptions(screen.getByLabelText('Rows per page'), '50')
    expect(onPageSizeChange).toHaveBeenCalledWith(50)
  })
})

describe('ConfirmDialog', () => {
  function Harness({ onConfirm }: { onConfirm: () => Promise<unknown> }) {
    const [open, setOpen] = useState(false)
    return (
      <>
        <button onClick={() => setOpen(true)}>Delete section</button>
        <ConfirmDialog
          open={open}
          onOpenChange={setOpen}
          title="Delete section A?"
          description="This cannot be undone."
          confirmLabel="Delete"
          destructive
          onConfirm={onConfirm}
        />
      </>
    )
  }

  it('waits for the async action, then closes and returns focus', async () => {
    let resolve!: () => void
    const onConfirm = vi.fn(() => new Promise<void>((r) => (resolve = r)))
    render(<Harness onConfirm={onConfirm} />)
    const opener = screen.getByRole('button', { name: 'Delete section' })
    await userEvent.click(opener)

    const dialog = screen.getByRole('alertdialog', { name: 'Delete section A?' })
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete' }))
    expect(onConfirm).toHaveBeenCalledOnce()
    expect(within(dialog).getByRole('button', { name: 'Delete' })).toBeDisabled()
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toBeDisabled()

    await act(async () => resolve())
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    // Radix moves focus back to the opener just after the dialog unmounts.
    await waitFor(() => expect(opener).toHaveFocus())
  })

  it('stays open when the action fails', async () => {
    render(<Harness onConfirm={() => Promise.reject(new Error('409'))} />)
    await userEvent.click(screen.getByRole('button', { name: 'Delete section' }))
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }))
    expect(screen.getByRole('alertdialog')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Delete' })).toBeEnabled()
  })

  it('cancels with Escape', async () => {
    const onConfirm = vi.fn(() => Promise.resolve())
    render(<Harness onConfirm={onConfirm} />)
    await userEvent.click(screen.getByRole('button', { name: 'Delete section' }))
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(onConfirm).not.toHaveBeenCalled()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Delete section' })).toHaveFocus())
  })
})

describe('MoneyText and DateText', () => {
  it('follow the UI language', async () => {
    const { rerender } = render(
      <>
        <MoneyText poisha={650000} />
        <DateText value="2026-03-15" />
      </>,
    )
    expect(screen.getByText('৳6,500.00')).toBeInTheDocument()
    expect(screen.getByText('15 Mar 2026')).toHaveAttribute('dateTime', '2026-03-15')

    await act(() => i18n.changeLanguage('bn'))
    rerender(
      <>
        <MoneyText poisha={650000} />
        <DateText value="2026-03-15" />
      </>,
    )
    expect(screen.getByText('৳৬,৫০০.০০')).toBeInTheDocument()
    expect(screen.getByText('১৫ মার্চ ২০২৬')).toBeInTheDocument()
    await act(() => i18n.changeLanguage('en'))
  })
})
