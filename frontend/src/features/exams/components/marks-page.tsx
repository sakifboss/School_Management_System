import { useQuery, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { getRouteApi } from '@tanstack/react-router'
import { AlertCircle, Check, Info, Loader2, Lock, NotebookPen, UsersRound } from 'lucide-react'
import { useCallback, useRef, useState, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { EmptyState } from '@/components/common/empty-state'
import { ErrorState } from '@/components/common/error-state'
import { SelectField } from '@/components/common/select-field'
import { LeaveGuard } from '@/components/common/unsaved-changes'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { useMe } from '@/features/auth/api'
import { defaultSection, myStaffQuery, useMySections } from '@/features/staff/my-sections'
import { fieldErrors, isApiError } from '@/lib/api/errors'
import { hasPermission } from '@/lib/auth/permissions'
import { localizeDigits } from '@/lib/format/numerals'
import { cn } from '@/lib/utils'

import { examQuery, marksQuery, useSaveMarksRow, type Exam, type ExamSubject, type MarksRow } from '../api'
import { useExamsError } from '../errors'
import {
  absentOf,
  belowPass,
  cellError,
  cellText,
  full,
  isDirty,
  isValid,
  partsOf,
  pass,
  rowFieldErrors,
  setAbsent,
  setCell,
  toRowInput,
  type Drafts,
  type Part,
} from '../marks-grid'
import { BackToExam } from './exam-setup'
import { ExamStatusBadge } from './exam-status-badge'

const route = getRouteApi('/_app/exams/$examId/marks')

/** /exams/$examId/marks?subject_id=&section_id=: pick a subject and section, then the grid. */
export function MarksPage() {
  const { t } = useTranslation()
  const { examId } = route.useParams()
  const search = route.useSearch()
  const navigate = route.useNavigate()
  const { data: exam } = useSuspenseQuery(examQuery(examId))
  const { data: me } = useMe()
  const all = hasPermission(me, 'sections:all')
  const sections = useMySections()
  const mine = useQuery({ ...myStaffQuery, enabled: !all })

  // Only sections of the exam's class that the user works with.
  const choices = sections.choices.filter((c) => c.classId === exam.class_id)
  const sectionId = search.section_id ?? defaultSection(choices)
  // A teacher's own subjects in this section come first and open by default.
  const own = new Set((mine.data?.assignments ?? []).filter((a) => a.section_id === sectionId).map((a) => a.subject_id))
  const isOwn = (s: ExamSubject) => all || own.has(s.subject_id)
  const subjects = [...exam.subjects].sort((a, b) => Number(isOwn(b)) - Number(isOwn(a)))
  const subject = exam.subjects.find((s) => s.id === search.subject_id) ?? subjects.find(isOwn) ?? subjects[0]

  return (
    <div className="space-y-6">
      <BackToExam exam={exam} />
      <header className="space-y-1">
        <h1 className="flex flex-wrap items-center gap-2 text-2xl font-semibold tracking-tight">
          {t('exams.marks.title')} <ExamStatusBadge status={exam.status} />
        </h1>
        <p className="text-sm text-muted-foreground">
          {exam.name} · {exam.class_name}
        </p>
      </header>

      <div className="grid gap-3 sm:grid-cols-3">
        <SelectField
          label={t('exams.marks.subject')}
          value={subject?.id ?? ''}
          options={subjects.map((s) => ({
            value: s.id,
            label: `${s.code} · ${s.name}${isOwn(s) ? '' : ` (${t('exams.marks.viewOnly')})`}`,
          }))}
          onChange={(e) => void navigate({ to: '.', search: { ...search, subject_id: e.target.value } })}
        />
        <SelectField
          label={t('exams.marks.section')}
          value={sectionId ?? ''}
          options={choices.map((c) => ({ value: c.sectionId, label: c.label }))}
          onChange={(e) => void navigate({ to: '.', search: { ...search, section_id: e.target.value } })}
        />
      </div>

      {sections.error ? (
        <ErrorState onRetry={() => void sections.refetch()} />
      ) : sections.isPending ? (
        <Skeleton className="h-72 w-full rounded-lg" aria-busy="true" />
      ) : !sectionId || !subject ? (
        <EmptyState
          icon={NotebookPen}
          title={t('exams.marks.noSectionsTitle')}
          description={subject ? t('exams.marks.noSections') : t('exams.setup.noSubjects')}
        />
      ) : (
        // A new subject or section starts with no unsaved edits.
        <Grid key={`${subject.id}:${sectionId}`} exam={exam} examSubjectId={subject.id} sectionId={sectionId} />
      )}
    </div>
  )
}

type RowState = { saving?: boolean; saved?: boolean; error?: string; fields?: Partial<Record<Part, string>> }

function Grid({ exam, examSubjectId, sectionId }: { exam: Exam; examSubjectId: string; sectionId: string }) {
  const { t, i18n } = useTranslation()
  const n = (v: number) => localizeDigits(v, i18n.language)
  const grid = useQuery(marksQuery(exam.id, examSubjectId, sectionId))
  const save = useSaveMarksRow(exam.id, examSubjectId, sectionId)
  const errs = useExamsError()

  // Unsaved edits per student (state renders, the ref is read by handlers
  // and the leave guard, which run after the last render).
  const [drafts, setDraftsState] = useState<Drafts>({})
  const draftsRef = useRef<Drafts>({})
  const setDrafts = useCallback((next: (d: Drafts) => Drafts) => {
    draftsRef.current = next(draftsRef.current)
    setDraftsState(draftsRef.current)
  }, [])
  const [rowState, setRowStateMap] = useState<Record<string, RowState>>({})
  const setRowState = (id: string, s: RowState) => setRowStateMap((m) => ({ ...m, [id]: s }))
  const saving = useRef(new Set<string>())
  const again = useRef(new Set<string>())
  // Handlers run after the last render, so they read the grid from the cache.
  const qc = useQueryClient()
  const latest = useCallback(
    () => qc.getQueryData(marksQuery(exam.id, examSubjectId, sectionId).queryKey),
    [qc, exam.id, examSubjectId, sectionId],
  )
  const [announce, setAnnounce] = useState('')
  const cells = useRef(new Map<string, HTMLInputElement>())

  const shouldBlock = useCallback(() => {
    const g = latest()
    if (!g) return false
    if (saving.current.size > 0) return true
    return g.rows.some((r) => isDirty(r, draftsRef.current[r.enrollment_id], g.subject))
  }, [latest])

  if (grid.error) return <ErrorState description={errs.message(grid.error)} onRetry={() => void grid.refetch()} />
  if (grid.isPending) return <Skeleton className="h-72 w-full rounded-lg" aria-busy="true" />

  const g = grid.data
  const subject = g.subject
  const parts = partsOf(subject)
  const cols = [...parts, 'absent'] as const
  const title = `${subject.code} · ${subject.name} — ${exam.class_name} · ${g.section_name}`
  const partLabel = (p: Part) => t(`academics.subjects.${p}`)

  if (g.rows.length === 0)
    return <EmptyState icon={UsersRound} title={title} description={t('exams.marks.noStudents')} />

  /** Per-row autosave: one PUT with this student only, when the row is left or Enter is pressed. */
  async function saveRow(id: string) {
    const cur = latest()
    const row = cur?.rows.find((r) => r.enrollment_id === id)
    if (!cur || !row || !cur.editable) return
    const d = draftsRef.current[id]
    if (!isDirty(row, d, cur.subject)) return
    if (!isValid(row, d, cur.subject)) {
      setRowState(id, { error: t('exams.marks.fixRow') })
      return
    }
    // One save per row at a time; edits made meanwhile are saved right after.
    if (saving.current.has(id)) {
      again.current.add(id)
      return
    }
    saving.current.add(id)
    setRowState(id, { saving: true })
    try {
      await save.mutateAsync(toRowInput(row, d, cur.subject))
      // The row now shows the saved marks; keep edits typed while it saved.
      if (draftsRef.current[id] === d)
        setDrafts((all) => {
          const { [id]: _, ...rest } = all
          return rest
        })
      setRowState(id, { saved: true })
      setAnnounce(t('exams.marks.savedRow', { name: row.full_name }))
    } catch (err) {
      const fields = rowFieldErrors(fieldErrors(err))
      const message = Object.keys(fields).length > 0 ? t('exams.marks.fixRow') : errs.message(err)
      setRowState(id, { error: message, fields })
      setAnnounce(t('exams.marks.rowFailed', { name: row.full_name, message }))
      // Published meanwhile (or no longer this teacher's subject): reload as read-only.
      if (isApiError(err) && (err.code === 'exam_locked' || err.code === 'subject_not_assigned')) {
        toast.error(message)
        void grid.refetch()
      }
    } finally {
      saving.current.delete(id)
      if (again.current.delete(id)) void saveRow(id)
    }
  }

  function focusCell(r: number, c: number) {
    const el = cells.current.get(
      `${Math.max(0, Math.min(g.rows.length - 1, r))}:${Math.max(0, Math.min(cols.length - 1, c))}`,
    )
    el?.focus()
    if (el?.type === 'text') el.select()
  }

  function onKey(ev: KeyboardEvent<HTMLInputElement>, r: number, c: number, row: MarksRow) {
    const el = ev.currentTarget
    const move = (dr: number, dc: number) => {
      ev.preventDefault()
      focusCell(r + dr, c + dc)
    }
    if (ev.key === 'Enter') {
      // Like a spreadsheet: Enter goes down (Shift+Enter up); the last row saves where it is.
      if (ev.shiftKey) return move(-1, 0)
      if (r === g.rows.length - 1) {
        ev.preventDefault()
        return void saveRow(row.enrollment_id)
      }
      return move(1, 0)
    }
    if (ev.key === 'ArrowDown') return move(1, 0)
    if (ev.key === 'ArrowUp') return move(-1, 0)
    // Marks are short numbers, so ← → always go to the next cell (no caret moving).
    if (ev.key === 'ArrowLeft') return move(0, -1)
    if (ev.key === 'ArrowRight') return move(0, 1)
    const text = el.type === 'text'
    if (ev.key === 'Escape' && text) {
      // Undo this cell's edit.
      const p = cols[c] as Part
      ev.preventDefault()
      setDrafts((d) => setCell(d, row, p, row[p] === null ? '' : String(row[p])))
    }
  }

  const entered = g.rows.filter((r) => r.entered).length

  return (
    <section className="space-y-4" aria-labelledby="marks-title">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 id="marks-title" className="font-medium">
            {title}
          </h2>
          <p className="text-sm text-muted-foreground">
            {t('exams.marks.entered', { entered: n(entered), total: n(g.rows.length) })} ·{' '}
            {parts
              .map((p) =>
                t('exams.marks.partScheme', {
                  part: partLabel(p),
                  full: n(full(subject, p)),
                  pass: n(pass(subject, p)),
                }),
              )
              .join(' · ')}
          </p>
        </div>
        {g.editable && <p className="max-w-md text-xs text-muted-foreground">{t('exams.marks.keys')}</p>}
      </div>

      {!g.editable ? (
        <p className="flex items-start gap-2 rounded-lg border bg-muted/40 p-3 text-sm">
          <Lock className="mt-0.5 size-4 shrink-0" aria-hidden />
          {g.exam_status === 'published' ? t('exams.marks.locked') : t('exams.marks.readOnly')}
        </p>
      ) : (
        subject.is_optional && (
          <p className="flex items-start gap-2 rounded-lg border bg-muted/40 p-3 text-sm">
            <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
            {t('exams.marks.optionalHint')}
          </p>
        )
      )}

      <div className="overflow-x-auto rounded-lg border">
        <table className="w-full border-collapse text-sm" aria-label={t('exams.marks.table', { title })}>
          <thead>
            <tr className="border-b bg-muted/50 text-left">
              <th scope="col" className="w-16 px-3 py-2 font-medium">
                {t('exams.marks.roll')}
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                {t('exams.marks.student')}
              </th>
              {parts.map((p) => (
                <th key={p} scope="col" className="w-28 px-3 py-2 text-right font-medium">
                  {partLabel(p)} <span className="font-normal text-muted-foreground">({n(full(subject, p))})</span>
                </th>
              ))}
              <th scope="col" className="w-20 px-3 py-2 text-center font-medium">
                {t('exams.marks.absent')}
              </th>
              <th scope="col" className="w-44 px-3 py-2 font-medium">
                <span className={g.editable ? undefined : 'sr-only'}>{t('exams.marks.saveState')}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {g.rows.map((row, r) => {
              const id = row.enrollment_id
              const d = drafts[id]
              const absent = absentOf(row, d)
              const st = rowState[id] ?? {}
              const dirty = isDirty(row, d, subject)
              return (
                <tr
                  key={id}
                  className={cn('border-b last:border-0', dirty && 'bg-amber-50/60 dark:bg-amber-500/5')}
                  // Focus left the row (to another row, or anywhere else): save it.
                  onBlur={(e) => {
                    if (g.editable && !e.currentTarget.contains(e.relatedTarget as Node | null)) void saveRow(id)
                  }}
                >
                  <td className="px-3 py-1.5 tabular-nums">{n(row.roll)}</td>
                  <th scope="row" className="px-3 py-1.5 text-left font-normal">
                    <span className="block">{row.full_name}</span>
                    {row.full_name_bn && (
                      <span className="block text-xs text-muted-foreground" lang="bn">
                        {row.full_name_bn}
                      </span>
                    )}
                  </th>
                  {parts.map((p, c) => {
                    const text = absent ? '' : cellText(row, d, p)
                    const local = cellError(text, full(subject, p))
                    const error = local
                      ? String(t(local.key as never, { max: n(local.max ?? 0) } as never))
                      : st.fields?.[p]
                    const below = !error && belowPass(text, pass(subject, p))
                    const hintId = `m-${r}-${p}`
                    return (
                      <td key={p} className="px-3 py-1.5 text-right align-top">
                        {g.editable ? (
                          <>
                            <Input
                              ref={(el) => {
                                if (el) cells.current.set(`${r}:${c}`, el)
                                else cells.current.delete(`${r}:${c}`)
                              }}
                              value={text}
                              inputMode="numeric"
                              autoComplete="off"
                              maxLength={4}
                              readOnly={absent}
                              placeholder={absent ? '—' : undefined}
                              aria-label={t('exams.marks.cellLabel', {
                                part: partLabel(p),
                                name: row.full_name,
                                full: n(full(subject, p)),
                              })}
                              aria-invalid={!!error || undefined}
                              aria-describedby={error || below ? hintId : undefined}
                              data-below-pass={below || undefined}
                              className={cn(
                                'ml-auto h-8 w-20 text-right tabular-nums',
                                below && 'border-destructive/50 font-semibold text-destructive',
                              )}
                              onFocus={(e) => e.currentTarget.select()}
                              onChange={(e) => setDrafts((all) => setCell(all, row, p, e.target.value))}
                              onKeyDown={(e) => onKey(e, r, c, row)}
                            />
                            {error ? (
                              <span id={hintId} className="mt-0.5 block text-xs text-destructive">
                                {error}
                              </span>
                            ) : (
                              below && (
                                <span id={hintId} className="sr-only">
                                  {t('exams.marks.belowPass', { pass: n(pass(subject, p)) })}
                                </span>
                              )
                            )}
                          </>
                        ) : (
                          <ReadOnlyMark row={row} part={p} subject={subject} />
                        )}
                      </td>
                    )
                  })}
                  <td className="px-3 py-1.5 text-center">
                    {g.editable ? (
                      <input
                        type="checkbox"
                        ref={(el) => {
                          if (el) cells.current.set(`${r}:${parts.length}`, el)
                          else cells.current.delete(`${r}:${parts.length}`)
                        }}
                        checked={absent}
                        aria-label={t('exams.marks.absentOf', { name: row.full_name })}
                        className="size-4 accent-primary"
                        onChange={(e) => setDrafts((all) => setAbsent(all, row, e.target.checked))}
                        onKeyDown={(e) => onKey(e, r, parts.length, row)}
                      />
                    ) : (
                      row.is_absent && <span className="text-xs font-medium">{t('exams.marks.absentShort')}</span>
                    )}
                  </td>
                  <td className="px-3 py-1.5">
                    {g.editable && (
                      <SaveState state={st} dirty={dirty} entered={row.entered} onRetry={() => void saveRow(id)} />
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted-foreground">
        <span className="font-semibold text-destructive" aria-hidden>
          ●
        </span>{' '}
        {t('exams.marks.legend')}
      </p>
      <p className="sr-only" aria-live="polite">
        {announce}
      </p>
      <LeaveGuard when={shouldBlock} />
    </section>
  )
}

function ReadOnlyMark({ row, part, subject }: { row: MarksRow; part: Part; subject: ExamSubject }) {
  const { t, i18n } = useTranslation()
  const v = row[part]
  if (row.is_absent || v === null) return <span className="text-muted-foreground">{t('common.none')}</span>
  const below = v < pass(subject, part)
  return (
    <span className={cn('tabular-nums', below && 'font-semibold text-destructive')}>
      {localizeDigits(v, i18n.language)}
      {below && <span className="sr-only"> {t('exams.marks.belowPass', { pass: pass(subject, part) })}</span>}
    </span>
  )
}

function SaveState({
  state,
  dirty,
  entered,
  onRetry,
}: {
  state: RowState
  dirty: boolean
  entered: boolean
  onRetry: () => void
}) {
  const { t } = useTranslation()
  if (state.saving)
    return (
      <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
        <Loader2 className="size-3.5 animate-spin" aria-hidden />
        {t('common.saving')}
      </span>
    )
  if (state.error)
    return (
      <span className="flex flex-wrap items-center gap-1 text-xs text-destructive">
        <AlertCircle className="size-3.5 shrink-0" aria-hidden />
        {state.error}
        <Button variant="link" size="sm" className="h-auto p-0 text-xs" onClick={onRetry}>
          {t('common.retry')}
        </Button>
      </span>
    )
  if (dirty) return <span className="text-xs text-amber-700 dark:text-amber-300">{t('exams.marks.notSaved')}</span>
  if (state.saved)
    return (
      <span className="inline-flex items-center gap-1 text-xs text-emerald-700 dark:text-emerald-300">
        <Check className="size-3.5" aria-hidden />
        {t('exams.marks.saved')}
      </span>
    )
  return entered ? null : <span className="text-xs text-muted-foreground">{t('exams.marks.notEntered')}</span>
}
