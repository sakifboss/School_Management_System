import { flexRender, getCoreRowModel, useReactTable, type ColumnDef } from '@tanstack/react-table'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useId, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { localizeDigits } from '@/lib/format/numerals'
import { PAGE_SIZES } from '@/lib/search'

import { EmptyState } from './empty-state'
import { ErrorState } from './error-state'

type Props<T> = {
  /** Accessible name of the table, e.g. "Students". */
  label: string
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- column value types differ per column
  columns: ColumnDef<T, any>[]
  /** undefined while the first page loads. */
  data: T[] | undefined
  isLoading?: boolean
  /** Showing the previous page's rows while the next ones load (keepPreviousData). */
  isRefreshing?: boolean
  /** A failed query: shows ErrorState with a retry button. */
  error?: unknown
  /** A specific message for the error (e.g. a translated API error code). */
  errorDescription?: string
  onRetry?: () => void

  // Server-side pagination (the API's {data, meta}). The route keeps page
  // and page_size in the URL and passes them in.
  page: number
  pageSize: number
  total: number
  onPageChange: (page: number) => void
  onPageSizeChange?: (pageSize: number) => void

  getRowId?: (row: T) => string
  /** For short lists that the API returns in one page (e.g. academic years). */
  hidePagination?: boolean
  emptyTitle?: string
  emptyDescription?: string
  emptyAction?: ReactNode
}

/**
 * The list table for every module. Loading shows skeleton rows, no rows
 * shows EmptyState, a failure shows ErrorState with retry (CLAUDE.md rule 5).
 * Pagination is server-side: TanStack Table only renders the current page.
 */
export function DataTable<T>({
  label,
  columns,
  data,
  isLoading,
  isRefreshing,
  error,
  errorDescription,
  onRetry,
  page,
  pageSize,
  total,
  onPageChange,
  onPageSizeChange,
  getRowId,
  hidePagination,
  emptyTitle,
  emptyDescription,
  emptyAction,
}: Props<T>) {
  const { t, i18n } = useTranslation()
  const sizeId = useId()
  const pages = Math.max(1, Math.ceil(total / pageSize))

  // The React Compiler lint can't follow TanStack Table's mutable instance;
  // this is the documented way to use it.
  // eslint-disable-next-line react-hooks/incompatible-library
  const table = useReactTable({
    data: data ?? [],
    columns,
    getCoreRowModel: getCoreRowModel(),
    manualPagination: true,
    pageCount: pages,
    getRowId,
  })

  if (error) return <ErrorState description={errorDescription} onRetry={onRetry} />

  const loading = isLoading || data === undefined
  const n = (v: number) => localizeDigits(v, i18n.language)

  return (
    <div className="space-y-3">
      <div className="overflow-x-auto rounded-lg border">
        <Table
          aria-label={label}
          aria-busy={loading || isRefreshing || undefined}
          className={isRefreshing ? 'opacity-60 transition-opacity' : undefined}
        >
          <TableHeader>
            {table.getHeaderGroups().map((group) => (
              <TableRow key={group.id}>
                {group.headers.map((header) => (
                  <TableHead key={header.id} scope="col">
                    {header.isPlaceholder ? null : flexRender(header.column.columnDef.header, header.getContext())}
                  </TableHead>
                ))}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {loading ? (
              Array.from({ length: Math.min(pageSize, 5) }, (_, i) => (
                <TableRow key={i} data-testid="skeleton-row">
                  {columns.map((_, j) => (
                    <TableCell key={j}>
                      <Skeleton className="h-4 w-full max-w-40" />
                    </TableCell>
                  ))}
                </TableRow>
              ))
            ) : table.getRowModel().rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={columns.length} className="p-0">
                  <EmptyState
                    title={emptyTitle ?? t('common.noResults')}
                    description={emptyDescription ?? t('common.noResultsHint')}
                    action={emptyAction}
                  />
                </TableCell>
              </TableRow>
            ) : (
              table.getRowModel().rows.map((row) => (
                <TableRow key={row.id}>
                  {row.getVisibleCells().map((cell) => (
                    <TableCell key={cell.id}>{flexRender(cell.column.columnDef.cell, cell.getContext())}</TableCell>
                  ))}
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      {!hidePagination && (
        <nav aria-label={label} className="flex flex-wrap items-center justify-between gap-3 text-sm">
          <span className="text-muted-foreground" aria-live="polite">
            {t('common.total', { total: n(total) })}
          </span>
          <div className="flex flex-wrap items-center gap-3">
            {onPageSizeChange && (
              <span className="flex items-center gap-2">
                <label htmlFor={sizeId} className="text-muted-foreground">
                  {t('common.rowsPerPage')}
                </label>
                {/* A native select: fully keyboard accessible, no portal needed. */}
                <select
                  id={sizeId}
                  className="h-8 rounded-md border bg-background px-2"
                  value={pageSize}
                  onChange={(e) => onPageSizeChange(Number(e.target.value))}
                >
                  {PAGE_SIZES.map((s) => (
                    <option key={s} value={s}>
                      {n(s)}
                    </option>
                  ))}
                </select>
              </span>
            )}
            <span>{t('common.pageOf', { page: n(page), pages: n(pages) })}</span>
            <span className="flex gap-1">
              <Button
                variant="outline"
                size="icon"
                aria-label={t('common.previous')}
                disabled={page <= 1 || loading}
                onClick={() => onPageChange(page - 1)}
              >
                <ChevronLeft className="size-4" />
              </Button>
              <Button
                variant="outline"
                size="icon"
                aria-label={t('common.next')}
                disabled={page >= pages || loading}
                onClick={() => onPageChange(page + 1)}
              >
                <ChevronRight className="size-4" />
              </Button>
            </span>
          </div>
        </nav>
      )}
    </div>
  )
}
