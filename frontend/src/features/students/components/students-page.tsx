import { useQuery } from '@tanstack/react-query'
import { getRouteApi, Link } from '@tanstack/react-router'
import { createColumnHelper } from '@tanstack/react-table'
import { ArrowUpRight, FileUp, Plus } from 'lucide-react'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'

import { Can } from '@/components/common/can'
import { DataTable } from '@/components/common/data-table'
import { PageHeader } from '@/components/common/page-header'
import { SearchInput } from '@/components/common/search-input'
import { SelectField } from '@/components/common/select-field'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { classesQuery, yearsQuery } from '@/features/academics/api'
import { localizeDigits } from '@/lib/format/numerals'

import { studentsQuery, type StudentListItem } from '../api'
import { useStudentsError } from '../errors'

const route = getRouteApi('/_app/students/')
const col = createColumnHelper<StudentListItem>()
const STATUSES = ['active', 'transferred', 'graduated', 'dropped'] as const

/** Admit / import / promote buttons; each page adds its own as it is built. */
function StudentActions() {
  const { t } = useTranslation()
  return (
    <Can permission="students:write">
      <Button variant="outline" asChild>
        <Link to="/students/import">
          <FileUp className="size-4" aria-hidden />
          {t('students.list.import')}
        </Link>
      </Button>
      <Button variant="outline" asChild>
        <Link to="/students/promote">
          <ArrowUpRight className="size-4" aria-hidden />
          {t('students.list.promote')}
        </Link>
      </Button>
      <Button asChild>
        <Link to="/students/new">
          <Plus className="size-4" aria-hidden />
          {t('students.list.admit')}
        </Link>
      </Button>
    </Can>
  )
}

export function StudentsPage() {
  const { t, i18n } = useTranslation()
  const n = (v: number) => localizeDigits(v, i18n.language)
  const search = route.useSearch()
  const navigate = route.useNavigate()
  const students = useQuery(studentsQuery(search))
  const years = useQuery(yearsQuery)
  const classes = useQuery(classesQuery)
  const errs = useStudentsError()

  // Filters live in the URL; changing one goes back to page 1.
  const setFilter = (patch: Partial<typeof search>) =>
    void navigate({ to: '.', search: { ...search, ...patch, page: 1 } })
  const sections = classes.data?.find((c) => c.id === search.class_id)?.sections ?? []
  const filtered = !!(search.class_id || search.section_id || search.status || search.q || search.academic_year_id)

  const columns = useMemo(
    () => [
      col.accessor('student_code', {
        header: t('students.list.code'),
        cell: (c) => <span className="font-mono text-xs">{c.getValue()}</span>,
      }),
      col.accessor('full_name', {
        header: t('students.list.name'),
        cell: ({ row }) => (
          <Link
            to="/students/$studentId"
            params={{ studentId: row.original.id }}
            className="group inline-flex flex-col font-medium underline-offset-4 hover:underline"
          >
            <span>{row.original.full_name}</span>
            {row.original.full_name_bn && (
              <span className="text-xs font-normal text-muted-foreground" lang="bn">
                {row.original.full_name_bn}
              </span>
            )}
          </Link>
        ),
      }),
      col.display({
        id: 'class',
        header: t('students.list.classSection'),
        cell: ({ row }) => `${row.original.enrollment.class_name} · ${row.original.enrollment.section_name}`,
      }),
      col.display({
        id: 'roll',
        header: t('students.list.roll'),
        cell: ({ row }) => <span className="tabular-nums">{n(row.original.enrollment.roll)}</span>,
      }),
      col.accessor('status', {
        header: t('students.list.status'),
        cell: (c) => (
          <Badge variant={c.getValue() === 'active' ? 'secondary' : 'outline'}>
            {t(`students.studentStatus.${c.getValue()}`)}
          </Badge>
        ),
      }),
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps -- n only depends on the language
    [t, i18n.language],
  )

  return (
    <>
      <PageHeader title={t('students.title')} description={t('students.description')} actions={<StudentActions />} />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <SelectField
          label={t('students.list.year')}
          value={search.academic_year_id ?? ''}
          // Empty = the active year (the API's default).
          placeholder={years.data?.find((y) => y.is_active)?.name ?? '…'}
          options={(years.data ?? []).filter((y) => !y.is_active).map((y) => ({ value: y.id, label: y.name }))}
          onChange={(e) => setFilter({ academic_year_id: e.target.value || undefined })}
        />
        <SelectField
          label={t('students.list.class')}
          value={search.class_id ?? ''}
          placeholder={t('students.list.allClasses')}
          options={(classes.data ?? []).map((c) => ({ value: c.id, label: c.name }))}
          // A section belongs to one class, so changing the class clears it.
          onChange={(e) => setFilter({ class_id: e.target.value || undefined, section_id: undefined })}
        />
        <SelectField
          label={t('students.list.section')}
          value={search.section_id ?? ''}
          placeholder={t('students.list.allSections')}
          disabled={!search.class_id}
          options={sections.map((s) => ({ value: s.id, label: s.name }))}
          onChange={(e) => setFilter({ section_id: e.target.value || undefined })}
        />
        <SelectField
          label={t('students.list.status')}
          value={search.status ?? ''}
          placeholder={t('students.list.allStatuses')}
          options={STATUSES.map((s) => ({ value: s, label: t(`students.studentStatus.${s}`) }))}
          onChange={(e) => setFilter({ status: (e.target.value || undefined) as typeof search.status })}
        />
        <div className="flex flex-col justify-end gap-2">
          <SearchInput
            value={search.q}
            label={t('common.search')}
            placeholder={t('students.list.searchPlaceholder')}
            onChange={(q) => setFilter({ q })}
          />
        </div>
      </div>
      {filtered && (
        <div>
          <Button
            variant="link"
            className="h-auto p-0"
            onClick={() => void navigate({ to: '.', search: { page: 1, page_size: search.page_size } })}
          >
            {t('students.list.clearFilters')}
          </Button>
        </div>
      )}

      <DataTable
        label={t('students.list.label')}
        columns={columns}
        data={students.data?.data}
        isLoading={students.isPending}
        isRefreshing={students.isPlaceholderData}
        error={students.error}
        errorDescription={students.error ? errs.message(students.error) : undefined}
        onRetry={() => void students.refetch()}
        page={search.page}
        pageSize={search.page_size}
        total={students.data?.meta.total ?? 0}
        onPageChange={(page) => void navigate({ to: '.', search: { ...search, page } })}
        onPageSizeChange={(page_size) => void navigate({ to: '.', search: { ...search, page_size, page: 1 } })}
        getRowId={(s) => s.id}
        emptyTitle={filtered ? undefined : t('students.list.emptyTitle')}
        emptyDescription={filtered ? undefined : t('students.list.emptyHint')}
      />
    </>
  )
}
