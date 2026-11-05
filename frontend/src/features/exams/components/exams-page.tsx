import { useQuery } from '@tanstack/react-query'
import { getRouteApi, Link } from '@tanstack/react-router'
import { createColumnHelper } from '@tanstack/react-table'
import { Plus } from 'lucide-react'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'

import { Can } from '@/components/common/can'
import { DataTable } from '@/components/common/data-table'
import { DateText } from '@/components/common/date-text'
import { PageHeader } from '@/components/common/page-header'
import { SelectField } from '@/components/common/select-field'
import { Button } from '@/components/ui/button'
import { classesQuery, yearsQuery } from '@/features/academics/api'

import { examsQuery, type Exam } from '../api'
import { useExamsError } from '../errors'
import { ExamStatusBadge } from './exam-status-badge'

const route = getRouteApi('/_app/exams/')
const col = createColumnHelper<Exam>()

export function ExamsPage() {
  const { t } = useTranslation()
  const search = route.useSearch()
  const navigate = route.useNavigate()
  const exams = useQuery(examsQuery(search))
  const years = useQuery(yearsQuery)
  const classes = useQuery(classesQuery)
  const errs = useExamsError()
  const setFilter = (patch: Partial<typeof search>) => void navigate({ to: '.', search: { ...search, ...patch } })

  const columns = useMemo(
    () => [
      col.accessor('name', {
        header: t('exams.list.name'),
        cell: ({ row }) => (
          <Link
            to="/exams/$examId"
            params={{ examId: row.original.id }}
            className="font-medium underline-offset-4 hover:underline"
          >
            {row.original.name}
          </Link>
        ),
      }),
      col.accessor('class_name', { header: t('exams.list.class') }),
      col.accessor('start_date', {
        header: t('exams.list.dates'),
        cell: ({ row }) => <ExamDates exam={row.original} />,
      }),
      col.accessor('status', {
        header: t('exams.list.status'),
        cell: ({ row }) => <ExamStatusBadge status={row.original.status} />,
      }),
    ],
    [t],
  )

  return (
    <>
      <PageHeader
        title={t('exams.title')}
        description={t('exams.description')}
        actions={
          <Can permission="exams:write">
            <Button asChild>
              <Link to="/exams/new" search={{ class_id: search.class_id }}>
                <Plus className="size-4" aria-hidden />
                {t('exams.list.add')}
              </Link>
            </Button>
          </Can>
        }
      />
      <div className="grid gap-3 sm:grid-cols-3">
        <SelectField
          label={t('exams.list.year')}
          value={search.academic_year_id ?? ''}
          placeholder={t('exams.list.activeYear')}
          options={(years.data ?? []).map((y) => ({ value: y.id, label: y.name }))}
          onChange={(e) => setFilter({ academic_year_id: e.target.value || undefined })}
        />
        <SelectField
          label={t('exams.list.class')}
          value={search.class_id ?? ''}
          placeholder={t('exams.list.allClasses')}
          options={(classes.data ?? []).map((c) => ({ value: c.id, label: c.name }))}
          onChange={(e) => setFilter({ class_id: e.target.value || undefined })}
        />
      </div>
      <DataTable
        label={t('exams.title')}
        columns={columns}
        data={exams.data}
        isLoading={exams.isPending}
        error={exams.error}
        errorDescription={exams.error ? errs.message(exams.error) : undefined}
        onRetry={() => void exams.refetch()}
        getRowId={(e) => e.id}
        page={1}
        pageSize={exams.data?.length ?? 0}
        total={exams.data?.length ?? 0}
        onPageChange={() => {}}
        hidePagination
        emptyTitle={t('exams.list.emptyTitle')}
        emptyDescription={t('exams.list.empty')}
      />
    </>
  )
}

/** "1 Jun 2026 – 15 Jun 2026", one date, or a dash. */
export function ExamDates({ exam }: { exam: Pick<Exam, 'start_date' | 'end_date'> }) {
  const { t } = useTranslation()
  const { start_date: from, end_date: to } = exam
  if (!from && !to) return <span className="text-muted-foreground">{t('common.none')}</span>
  return (
    <span className="whitespace-nowrap tabular-nums">
      {from && <DateText value={from} />}
      {from && to && ' – '}
      {to && <DateText value={to} />}
    </span>
  )
}
