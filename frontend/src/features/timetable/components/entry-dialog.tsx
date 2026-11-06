import { zodResolver } from '@hookform/resolvers/zod'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { FormDialog } from '@/components/common/form-dialog'
import { SelectField } from '@/components/common/select-field'
import { classSubjectsQuery } from '@/features/academics/api'
import { assignmentsQuery, teachersQuery } from '@/features/staff/api'
import { fieldErrors } from '@/lib/api/errors'

import { conflictsOf, roomsQuery, useSaveEntry, type Conflict, type Day, type Entry, type Period } from '../api'
import { useTimetableError } from '../errors'
import { DAYS, entrySchema, type EntryValues } from '../schemas'
import { useConflictText } from '../use-conflict-text'

export type EntryTarget = { mode: 'add'; day: Day; periodId: string } | { mode: 'edit'; entry: Entry }

type Props = {
  target: EntryTarget | null
  onOpenChange: (open: boolean) => void
  section: { id: string; classId: string; name: string }
  periods: Period[]
  days: readonly Day[]
  /** A clash: the grid marks the slot that was asked for. */
  onClash: (day: Day, periodId: string, conflicts: Conflict[]) => void
}

const FIELDS = ['day', 'period_id', 'subject_id', 'staff_id', 'room_id'] as const

/** Add a class to a slot, or change / move one (the keyboard way to move). */
export function EntryDialog({ target, onOpenChange, section, periods, days, onClash }: Props) {
  const { t } = useTranslation()
  const subjects = useQuery({ ...classSubjectsQuery(section.classId), enabled: !!target })
  const teachers = useQuery({ ...teachersQuery, enabled: !!target })
  const rooms = useQuery({ ...roomsQuery, enabled: !!target })
  const assignments = useQuery({ ...assignmentsQuery({ section_id: section.id }), enabled: !!target })
  const save = useSaveEntry()
  const errs = useTimetableError()
  const text = useConflictText()
  const [conflicts, setConflicts] = useState<Conflict[]>([])
  const form = useForm<EntryValues>({ resolver: zodResolver(entrySchema) })
  const { errors } = form.formState

  useEffect(() => {
    if (!target) return
    form.reset(
      target.mode === 'edit'
        ? {
            day: target.entry.day,
            period_id: target.entry.period_id,
            subject_id: target.entry.subject_id,
            staff_id: target.entry.staff_id,
            room_id: target.entry.room_id ?? '',
          }
        : { day: target.day, period_id: target.periodId, subject_id: '', staff_id: '', room_id: '' },
    )
  }, [target, form])

  // Picking a subject suggests the teacher assigned to it in this section.
  const subjectId = useWatch({ control: form.control, name: 'subject_id' })
  useEffect(() => {
    if (target?.mode !== 'add' || !subjectId) return
    const assigned = assignments.data?.find((a) => a.subject_id === subjectId)
    if (assigned && !form.getValues('staff_id')) form.setValue('staff_id', assigned.staff_id)
  }, [subjectId, assignments.data, target, form])

  const onSubmit = form.handleSubmit(async (v) => {
    setConflicts([])
    try {
      await save.mutateAsync({
        id: target?.mode === 'edit' ? target.entry.id : undefined,
        body: {
          day: v.day,
          period_id: v.period_id,
          section_id: section.id,
          subject_id: v.subject_id,
          staff_id: v.staff_id,
          room_id: v.room_id || null,
        },
      })
      toast.success(target?.mode === 'edit' ? t('common.saved') : t('timetable.entry.added'))
      onOpenChange(false)
    } catch (err) {
      const cs = conflictsOf(err)
      if (cs.length > 0) {
        setConflicts(cs)
        onClash(v.day, v.period_id, cs)
        return
      }
      const f = fieldErrors(err)
      let any = false
      for (const k of FIELDS)
        if (f[k]) {
          form.setError(k, { type: 'server', message: f[k] })
          any = true
        }
      if (!any) form.setError('root.server', { type: 'server', message: errs.message(err) })
    }
  })

  return (
    <FormDialog
      open={!!target}
      onOpenChange={onOpenChange}
      title={target?.mode === 'edit' ? t('timetable.entry.editTitle') : t('timetable.entry.addTitle')}
      description={section.name}
      onSubmit={onSubmit}
      pending={save.isPending}
      error={errors.root?.server?.message}
    >
      {conflicts.length > 0 && (
        <div role="alert" className="rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm">
          <p className="font-medium text-destructive">{t('timetable.clash.title')}</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">
            {conflicts.map((c) => (
              <li key={`${c.kind}:${c.entry.id}`}>{text(c)}</li>
            ))}
          </ul>
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField
          label={t('timetable.entry.day')}
          options={(days.length ? days : DAYS).map((d) => ({ value: d, label: t(`timetable.days.${d}`) }))}
          error={errors.day}
          {...form.register('day')}
        />
        <SelectField
          label={t('timetable.entry.period')}
          options={periods
            .filter((p) => !p.is_break)
            .map((p) => ({ value: p.id, label: `${p.name} (${p.start_time})` }))}
          error={errors.period_id}
          {...form.register('period_id')}
        />
      </div>
      <SelectField
        label={t('timetable.entry.subject')}
        placeholder={t('timetable.entry.pick')}
        options={(subjects.data ?? []).map((s) => ({ value: s.subject_id, label: `${s.code} · ${s.name}` }))}
        error={errors.subject_id}
        {...form.register('subject_id')}
      />
      <SelectField
        label={t('timetable.entry.teacher')}
        placeholder={t('timetable.entry.pick')}
        hint={t('timetable.entry.teacherHint')}
        options={(teachers.data ?? []).map((s) => ({ value: s.id, label: s.full_name }))}
        error={errors.staff_id}
        {...form.register('staff_id')}
      />
      <SelectField
        label={t('timetable.entry.room')}
        placeholder={t('timetable.entry.noRoom')}
        options={(rooms.data ?? []).map((r) => ({ value: r.id, label: r.name }))}
        error={errors.room_id}
        {...form.register('room_id')}
      />
    </FormDialog>
  )
}
