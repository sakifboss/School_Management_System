import { zodResolver } from '@hookform/resolvers/zod'
import { useQuery } from '@tanstack/react-query'
import { createColumnHelper } from '@tanstack/react-table'
import { ArrowRightLeft } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { Can } from '@/components/common/can'
import { DataTable } from '@/components/common/data-table'
import { FormDialog } from '@/components/common/form-dialog'
import { SelectField } from '@/components/common/select-field'
import { TextField } from '@/components/common/text-field'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { classesQuery, yearsQuery } from '@/features/academics/api'
import { intInput } from '@/features/academics/schemas'
import { isApiError } from '@/lib/api/errors'
import { applyApiErrors } from '@/lib/api/form-errors'
import { localizeDigits } from '@/lib/format/numerals'

import { useUpdatePlacement, type Enrollment, type StudentProfile } from '../api'
import { useStudentsError } from '../errors'
import { placementSchema, type PlacementValues } from '../schemas'

const col = createColumnHelper<Enrollment>()

export function EnrollmentsTab({ student }: { student: StudentProfile }) {
  const { t, i18n } = useTranslation()
  const n = (v: number) => localizeDigits(v, i18n.language)
  const years = useQuery(yearsQuery)
  const activeYear = years.data?.find((y) => y.is_active)
  // Only the active enrollment of the active year can be moved.
  const movable = student.enrollments.find((e) => e.status === 'active' && e.academic_year_id === activeYear?.id)
  const [moving, setMoving] = useState(false)

  const columns = useMemo(
    () => [
      col.accessor('academic_year_name', {
        header: t('students.fields.year'),
        cell: (c) => <span className="font-medium">{c.getValue()}</span>,
      }),
      col.display({
        id: 'class',
        header: t('students.fields.class'),
        cell: ({ row }) => `${row.original.class_name} · ${row.original.section_name}`,
      }),
      col.accessor('roll', {
        header: t('students.fields.roll'),
        cell: (c) => <span className="tabular-nums">{n(c.getValue())}</span>,
      }),
      col.accessor('status', {
        header: t('students.fields.status'),
        cell: ({ row }) => (
          <span className="flex flex-wrap items-center gap-1">
            <Badge variant={row.original.status === 'active' ? 'secondary' : 'outline'}>
              {t(`students.enrollmentStatus.${row.original.status}`)}
            </Badge>
            {row.original.promoted_from_id && (
              <span className="text-xs text-muted-foreground">{t('students.profile.promotedFrom')}</span>
            )}
          </span>
        ),
      }),
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps -- n only depends on the language
    [t, i18n.language],
  )

  return (
    <section className="space-y-4">
      {movable && (
        <div className="flex justify-end">
          <Can permission="students:write">
            <Button variant="outline" onClick={() => setMoving(true)}>
              <ArrowRightLeft className="size-4" aria-hidden />
              {t('students.profile.changePlacement')}
            </Button>
          </Can>
        </div>
      )}
      <DataTable
        label={t('students.profile.tabs.enrollments')}
        columns={columns}
        data={student.enrollments}
        page={1}
        pageSize={100}
        total={student.enrollments.length}
        onPageChange={() => {}}
        hidePagination
        getRowId={(e) => e.id}
      />
      {movable && (
        <PlacementDialog open={moving} onOpenChange={setMoving} studentId={student.id} enrollment={movable} />
      )}
    </section>
  )
}

function PlacementDialog({
  open,
  onOpenChange,
  studentId,
  enrollment,
}: {
  open: boolean
  onOpenChange: (o: boolean) => void
  studentId: string
  enrollment: Enrollment
}) {
  const { t } = useTranslation()
  const classes = useQuery(classesQuery)
  const sections = classes.data?.find((c) => c.id === enrollment.class_id)?.sections ?? []
  const update = useUpdatePlacement(studentId)
  const errs = useStudentsError()
  const form = useForm<PlacementValues>({ resolver: zodResolver(placementSchema) })
  const { errors } = form.formState

  useEffect(() => {
    if (open) form.reset({ section_id: enrollment.section_id, roll: enrollment.roll })
  }, [open, enrollment, form])

  const onSubmit = form.handleSubmit(async (v) => {
    try {
      await update.mutateAsync({ enrollmentId: enrollment.id, ...v })
      toast.success(t('common.saved'))
      onOpenChange(false)
    } catch (err) {
      // roll_taken's detail value is the number, so map the code to the field.
      if (isApiError(err) && err.code === 'roll_taken') {
        form.setError('roll', { type: 'server', message: t('students.errors.roll_taken') }, { shouldFocus: true })
        return
      }
      applyApiErrors(err, form.setError, ['section_id', 'roll'], { fallback: errs.message(err) })
    }
  })

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('students.profile.placementTitle')}
      description={`${t('students.profile.placementHint')} (${enrollment.class_name}, ${enrollment.academic_year_name})`}
      onSubmit={onSubmit}
      pending={update.isPending}
      error={errors.root?.server?.message}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField
          label={t('students.fields.section')}
          options={sections.map((s) => ({ value: s.id, label: s.name }))}
          error={errors.section_id}
          {...form.register('section_id')}
        />
        <TextField
          label={t('students.fields.roll')}
          type="number"
          inputMode="numeric"
          min={1}
          max={9999}
          registration={form.register('roll', intInput)}
          error={errors.roll}
        />
      </div>
    </FormDialog>
  )
}
