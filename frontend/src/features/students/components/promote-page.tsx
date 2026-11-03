import { useQuery } from '@tanstack/react-query'
import { getRouteApi, useNavigate } from '@tanstack/react-router'
import { ArrowRight, Loader2, Users } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { EmptyState } from '@/components/common/empty-state'
import { FormAlert } from '@/components/common/form-alert'
import { PageHeader } from '@/components/common/page-header'
import { SelectField } from '@/components/common/select-field'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { classesQuery, yearsQuery } from '@/features/academics/api'
import { isApiError } from '@/lib/api/errors'
import { localizeDigits } from '@/lib/format/numerals'

import { studentsQuery, usePromote, type PromotionRequest } from '../api'
import { useStudentsError } from '../errors'

const route = getRouteApi('/_app/students/promote')
type RollMode = PromotionRequest['roll_mode']
const MODES: RollMode[] = ['keep', 'sequential', 'manual']

/**
 * Promotion: pick a class section of one year, tick students, choose the new
 * year / class / section and how rolls are given. The API moves all of them
 * or none (old enrollments become "promoted").
 */
export function PromotePage() {
  const { t, i18n } = useTranslation()
  const n = (v: number) => localizeDigits(v, i18n.language)
  const navigate = useNavigate()
  const search = route.useSearch()
  const nav = route.useNavigate()
  const years = useQuery(yearsQuery)
  const classes = useQuery(classesQuery)
  const promote = usePromote()
  const errs = useStudentsError()

  const fromYear = search.academic_year_id ?? years.data?.find((y) => y.is_active)?.id
  const fromClass = classes.data?.find((c) => c.id === search.class_id)
  const roster = useQuery({
    ...studentsQuery({
      academic_year_id: fromYear,
      section_id: search.section_id,
      status: 'active',
      page: 1,
      page_size: 100,
    }),
    enabled: !!search.section_id && !!fromYear,
  })
  // Only enrollments still active in that year can move.
  const rows = (roster.data?.data ?? []).filter((s) => s.enrollment.status === 'active')

  // UI state: who is ticked, the target and the rolls (not server data).
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [toYear, setToYear] = useState('')
  const [toClass, setToClass] = useState('')
  const [toSection, setToSection] = useState('')
  const [mode, setMode] = useState<RollMode>('keep')
  const [rolls, setRolls] = useState<Record<string, string>>({})
  const [error, setError] = useState<string | null>(null)
  const [rollErrors, setRollErrors] = useState<Record<string, string>>({})

  // The next class by level is the usual target.
  const nextClass = useMemo(() => {
    if (!fromClass || !classes.data) return undefined
    return [...classes.data]
      .sort((a, b) => a.numeric_level - b.numeric_level)
      .find((c) => c.numeric_level > fromClass.numeric_level)
  }, [fromClass, classes.data])
  const targetClassId = toClass || nextClass?.id || ''
  const targetSections = classes.data?.find((c) => c.id === targetClassId)?.sections ?? []
  const chosen = rows.filter((r) => selected.has(r.enrollment.id))

  function setFrom(patch: Partial<typeof search>) {
    setSelected(new Set())
    setRolls({})
    setError(null)
    void nav({ to: '.', search: { ...search, ...patch } })
  }

  async function submit() {
    setError(null)
    setRollErrors({})
    if (chosen.length === 0) return setError(t('students.promote.needSelection'))
    if (!toYear || !toSection) return setError(t('students.promote.needTarget'))
    const body: PromotionRequest = {
      to_academic_year_id: toYear,
      to_class_id: targetClassId || undefined,
      to_section_id: toSection,
      roll_mode: mode,
      items: chosen.map((r) => ({
        enrollment_id: r.enrollment.id,
        ...(mode === 'manual' ? { roll: Number(rolls[r.enrollment.id]) } : {}),
      })),
    }
    if (mode === 'manual') {
      const bad = Object.fromEntries(
        chosen
          .filter(
            (r) =>
              !/^\d+$/.test(rolls[r.enrollment.id] ?? '') ||
              Number(rolls[r.enrollment.id]) < 1 ||
              Number(rolls[r.enrollment.id]) > 9999,
          )
          .map((r) => [r.enrollment.id, t('validation.rollRange')]),
      )
      if (Object.keys(bad).length > 0) return setRollErrors(bad)
    }
    try {
      const created = await promote.mutateAsync(body)
      toast.success(t('students.promote.promoted', { n: n(created.length) }))
      await navigate({
        to: '/students',
        search: { academic_year_id: toYear, class_id: targetClassId, section_id: toSection, page: 1, page_size: 20 },
      })
    } catch (err) {
      // roll_taken points at an item: {"items[2].roll": 5}
      if (isApiError(err) && err.code === 'roll_taken') {
        const key = Object.keys(err.details).find((k) => /^items\[\d+\]/.test(k))
        const item = key ? chosen[Number(/\d+/.exec(key)![0])] : undefined
        if (item && mode === 'manual') setRollErrors({ [item.enrollment.id]: t('students.errors.roll_taken') })
      }
      setError(errs.message(err))
    }
  }

  const allTicked = rows.length > 0 && chosen.length === rows.length

  return (
    <>
      <PageHeader title={t('students.promote.title')} description={t('students.promote.hint')} />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>{t('students.promote.from')}</h2>
            </CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-3">
            <SelectField
              label={t('students.fields.year')}
              value={search.academic_year_id ?? ''}
              placeholder={years.data?.find((y) => y.is_active)?.name ?? '…'}
              options={(years.data ?? []).filter((y) => !y.is_active).map((y) => ({ value: y.id, label: y.name }))}
              onChange={(e) => setFrom({ academic_year_id: e.target.value || undefined })}
            />
            <SelectField
              label={t('students.fields.class')}
              value={search.class_id ?? ''}
              placeholder={t('students.fields.select')}
              options={(classes.data ?? []).map((c) => ({ value: c.id, label: c.name }))}
              onChange={(e) => setFrom({ class_id: e.target.value || undefined, section_id: undefined })}
            />
            <SelectField
              label={t('students.fields.section')}
              value={search.section_id ?? ''}
              placeholder={t('students.fields.select')}
              disabled={!fromClass}
              options={(fromClass?.sections ?? []).map((s) => ({ value: s.id, label: s.name }))}
              onChange={(e) => setFrom({ section_id: e.target.value || undefined })}
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>
              <h2>{t('students.promote.to')}</h2>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-3">
              <SelectField
                label={t('students.promote.toYear')}
                value={toYear}
                placeholder={t('students.fields.select')}
                options={(years.data ?? [])
                  .filter((y) => y.id !== fromYear)
                  .map((y) => ({ value: y.id, label: y.name }))}
                onChange={(e) => setToYear(e.target.value)}
              />
              <SelectField
                label={t('students.promote.toClass')}
                value={targetClassId}
                placeholder={t('students.fields.select')}
                hint={t('students.promote.toClassHint')}
                options={(classes.data ?? []).map((c) => ({ value: c.id, label: c.name }))}
                onChange={(e) => {
                  setToClass(e.target.value)
                  setToSection('')
                }}
              />
              <SelectField
                label={t('students.promote.toSection')}
                value={toSection}
                placeholder={t('students.fields.select')}
                disabled={!targetClassId}
                options={targetSections.map((s) => ({ value: s.id, label: s.name }))}
                onChange={(e) => setToSection(e.target.value)}
              />
            </div>
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">{t('students.promote.rollMode')}</legend>
              {MODES.map((m) => (
                <label key={m} className="flex items-center gap-2 text-sm">
                  <input
                    type="radio"
                    name="roll-mode"
                    value={m}
                    checked={mode === m}
                    onChange={() => setMode(m)}
                    className="size-4 accent-primary"
                  />
                  {t(`students.promote.rollModes.${m}`)}
                </label>
              ))}
            </fieldset>
          </CardContent>
        </Card>
      </div>

      {!search.section_id ? (
        <EmptyState icon={Users} title={t('students.promote.pickClass')} />
      ) : roster.isPending ? (
        <Skeleton className="h-48 w-full rounded-lg" aria-busy="true" />
      ) : rows.length === 0 ? (
        <EmptyState icon={Users} title={t('students.promote.noStudents')} />
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <Table aria-label={t('students.promote.title')}>
            <TableHeader>
              <TableRow>
                <TableHead className="w-10">
                  <Checkbox
                    checked={allTicked ? true : chosen.length > 0 ? 'indeterminate' : false}
                    onCheckedChange={(v) => setSelected(v ? new Set(rows.map((r) => r.enrollment.id)) : new Set())}
                    aria-label={t('students.promote.selectAll')}
                  />
                </TableHead>
                <TableHead scope="col">{t('students.fields.roll')}</TableHead>
                <TableHead scope="col">{t('students.list.name')}</TableHead>
                {mode === 'manual' && <TableHead scope="col">{t('students.fields.roll')} →</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => {
                const id = r.enrollment.id
                const on = selected.has(id)
                return (
                  <TableRow key={id} data-state={on ? 'selected' : undefined}>
                    <TableCell>
                      <Checkbox
                        checked={on}
                        onCheckedChange={(v) =>
                          setSelected((prev) => {
                            const next = new Set(prev)
                            if (v) next.add(id)
                            else next.delete(id)
                            return next
                          })
                        }
                        aria-label={r.full_name}
                      />
                    </TableCell>
                    <TableCell className="tabular-nums">{n(r.enrollment.roll)}</TableCell>
                    <TableCell>{r.full_name}</TableCell>
                    {mode === 'manual' && (
                      <TableCell>
                        {on && (
                          <div className="space-y-1">
                            <Input
                              type="number"
                              inputMode="numeric"
                              min={1}
                              max={9999}
                              className="w-24"
                              value={rolls[id] ?? ''}
                              aria-label={t('students.promote.newRoll', { name: r.full_name })}
                              aria-invalid={!!rollErrors[id] || undefined}
                              onChange={(e) => setRolls((prev) => ({ ...prev, [id]: e.target.value }))}
                            />
                            {rollErrors[id] && <p className="text-xs text-destructive">{rollErrors[id]}</p>}
                          </div>
                        )}
                      </TableCell>
                    )}
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </div>
      )}

      {error && <FormAlert>{error}</FormAlert>}
      <div className="flex flex-wrap items-center justify-end gap-3">
        <span className="text-sm text-muted-foreground" aria-live="polite">
          {t('students.promote.selected', { n: n(chosen.length) })}
        </span>
        <Button disabled={promote.isPending || chosen.length === 0} onClick={() => void submit()}>
          {promote.isPending ? (
            <Loader2 className="size-4 animate-spin" aria-hidden />
          ) : (
            <ArrowRight className="size-4" aria-hidden />
          )}
          {t('students.promote.submit', { n: n(chosen.length) })}
        </Button>
      </div>
    </>
  )
}
