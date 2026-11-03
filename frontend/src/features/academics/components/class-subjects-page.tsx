import { useQueries, useQuery } from '@tanstack/react-query'
import { useBlocker } from '@tanstack/react-router'
import { Loader2, Table2 } from 'lucide-react'
import { useCallback, useRef, useState, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { EmptyState } from '@/components/common/empty-state'
import { ErrorState } from '@/components/common/error-state'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Skeleton } from '@/components/ui/skeleton'
import { useMe } from '@/features/auth/api'
import { hasPermission } from '@/lib/auth/permissions'
import { localizeDigits } from '@/lib/format/numerals'
import { cn } from '@/lib/utils'

import { allSubjectsQuery, classesQuery, classSubjectsQuery, useSetClassSubjects } from '../api'
import { buildClassSubjects, cellState, countEdits, setCell, type CellState, type Edits } from '../class-subjects'
import { useAcademicsError } from '../errors'

/**
 * Subjects (rows) × classes (columns). Tick what each class studies; press
 * "O" (or click "Optional") for a class's 4th / optional subject. Changes are
 * collected and saved together, one PUT per changed class.
 *
 * Keyboard (CLAUDE.md rule 8): the grid is ONE tab stop; arrow keys move
 * between cells, Home/End jump to the row ends, Space ticks, O = optional.
 */
export function ClassSubjectsPage() {
  const { t, i18n } = useTranslation()
  const classes = useQuery(classesQuery)
  const subjects = useQuery(allSubjectsQuery)
  const lists = useQueries({ queries: (classes.data ?? []).map((c) => classSubjectsQuery(c.id)) })
  const { data: me } = useMe()
  const canWrite = hasPermission(me, 'academics:write')
  const save = useSetClassSubjects()
  const errs = useAcademicsError()

  // Only the user's unsaved edits live in state; what's saved stays in Query.
  // editsRef is updated in the same handler as the state, so the leave guard
  // below always sees the latest edits (no effect in between).
  const [edits, setEditsState] = useState<Edits>({})
  const editsRef = useRef<Edits>({})
  const setEdits = useCallback((next: Edits | ((e: Edits) => Edits)) => {
    const value = typeof next === 'function' ? next(editsRef.current) : next
    editsRef.current = value
    setEditsState(value)
  }, [])
  const [saving, setSaving] = useState(false)
  const dirty = countEdits(edits) > 0

  // Warn before leaving with unsaved changes (in-app navigation and tab close).
  const shouldBlock = useCallback(() => countEdits(editsRef.current) > 0, [])
  const blocker = useBlocker({ shouldBlockFn: shouldBlock, enableBeforeUnload: shouldBlock, withResolver: true })

  // Roving focus: only one cell is in the tab order at a time.
  const [focus, setFocus] = useState({ r: 0, c: 0 })
  const cells = useRef(new Map<string, HTMLButtonElement>())

  const classList = classes.data ?? []
  const subjectList = subjects.data ?? []
  const listOf = (i: number) => lists[i]?.data

  const loading = classes.isPending || subjects.isPending || lists.some((l) => l.isPending)
  const error = classes.error ?? subjects.error ?? lists.find((l) => l.error)?.error

  function change(ci: number, subjectId: string, next: CellState) {
    const klass = classList[ci]
    if (!klass) return
    setEdits((e) => setCell(e, listOf(ci), klass.id, subjectId, next))
  }

  function onCellKey(e: KeyboardEvent<HTMLButtonElement>, r: number, c: number) {
    const rows = subjectList.length
    const cols = classList.length
    let next: { r: number; c: number } | null = null
    if (e.key === 'ArrowRight') next = { r, c: Math.min(cols - 1, c + 1) }
    else if (e.key === 'ArrowLeft') next = { r, c: Math.max(0, c - 1) }
    else if (e.key === 'ArrowDown') next = { r: Math.min(rows - 1, r + 1), c }
    else if (e.key === 'ArrowUp') next = { r: Math.max(0, r - 1), c }
    else if (e.key === 'Home') next = { r, c: 0 }
    else if (e.key === 'End') next = { r, c: cols - 1 }
    else if ((e.key === 'o' || e.key === 'O') && canWrite) {
      e.preventDefault()
      const subjectId = subjectList[r]!.id
      const state = cellState(listOf(c), edits, classList[c]!.id, subjectId)
      change(c, subjectId, state === 'optional' ? 'on' : 'optional')
      return
    }
    if (!next) return
    e.preventDefault()
    setFocus(next)
    cells.current.get(`${next.r}:${next.c}`)?.focus()
  }

  async function saveAll() {
    setSaving(true)
    const ids = Object.keys(edits)
    const results = await Promise.allSettled(
      ids.map((classId) => {
        const i = classList.findIndex((c) => c.id === classId)
        return save.mutateAsync({ classId, body: buildClassSubjects(listOf(i), edits[classId], subjectList) })
      }),
    )
    // Keep the edits of classes that failed, drop the saved ones.
    const saved = ids.filter((_, i) => results[i]?.status === 'fulfilled')
    setEdits((e) => Object.fromEntries(Object.entries(e).filter(([id]) => !saved.includes(id))))
    setSaving(false)
    if (saved.length > 0)
      toast.success(t('academics.classSubjects.savedClasses', { classes: localizeDigits(saved.length, i18n.language) }))
    const failed = results.find((r) => r.status === 'rejected')
    if (failed?.status === 'rejected') toast.error(errs.message(failed.reason))
  }

  if (error)
    return (
      <ErrorState
        onRetry={() => void Promise.all([classes.refetch(), subjects.refetch(), ...lists.map((l) => l.refetch())])}
      />
    )
  if (loading) return <Skeleton className="h-72 w-full rounded-lg" aria-busy="true" />
  if (classList.length === 0 || subjectList.length === 0) {
    return (
      <EmptyState
        icon={Table2}
        title={t('academics.classSubjects.title')}
        description={t('academics.classSubjects.needData')}
      />
    )
  }

  const editCount = countEdits(edits)
  return (
    <section className="space-y-4 pb-20">
      <div>
        <h2 className="font-medium">{t('academics.classSubjects.title')}</h2>
        <p className="text-sm text-muted-foreground">{t('academics.classSubjects.hint')}</p>
      </div>

      <div className="overflow-x-auto rounded-lg border">
        <table className="w-full border-collapse text-sm" aria-label={t('academics.classSubjects.matrix')}>
          <thead>
            <tr className="border-b bg-muted/50">
              <th scope="col" className="sticky left-0 z-10 bg-muted px-3 py-2 text-left font-medium">
                {t('academics.classSubjects.subject')}
              </th>
              {classList.map((c) => (
                <th key={c.id} scope="col" className="px-2 py-2 text-center font-medium whitespace-nowrap">
                  {c.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {subjectList.map((s, r) => (
              <tr key={s.id} className="border-b last:border-0">
                <th
                  scope="row"
                  className="sticky left-0 z-10 bg-background px-3 py-1.5 text-left font-normal whitespace-nowrap"
                >
                  <span className="mr-2 font-mono text-xs text-muted-foreground">{s.code}</span>
                  {s.name}
                </th>
                {classList.map((c, ci) => {
                  const state = cellState(listOf(ci), edits, c.id, s.id)
                  const edited = edits[c.id]?.[s.id] !== undefined
                  return (
                    <td
                      key={c.id}
                      className={cn('group px-2 py-1.5 text-center', edited && 'bg-amber-100/70 dark:bg-amber-500/15')}
                    >
                      <div className="flex items-center justify-center gap-1">
                        <Checkbox
                          ref={(el) => {
                            if (el) cells.current.set(`${r}:${ci}`, el)
                            else cells.current.delete(`${r}:${ci}`)
                          }}
                          tabIndex={focus.r === r && focus.c === ci ? 0 : -1}
                          checked={state !== 'off'}
                          disabled={!canWrite || saving}
                          aria-label={t('academics.classSubjects.studies', { class: c.name, subject: s.name })}
                          onFocus={() => setFocus({ r, c: ci })}
                          onKeyDown={(e) => onCellKey(e, r, ci)}
                          onCheckedChange={(v) => change(ci, s.id, v ? 'on' : 'off')}
                        />
                        {state !== 'off' && (
                          <button
                            type="button"
                            tabIndex={-1} // keyboard users press "O" on the cell instead
                            disabled={!canWrite || saving}
                            aria-pressed={state === 'optional'}
                            aria-label={t('academics.classSubjects.optionalFor', { class: c.name, subject: s.name })}
                            onClick={() => change(ci, s.id, state === 'optional' ? 'on' : 'optional')}
                            className={cn(
                              'rounded px-1 text-[10px] leading-4 font-medium uppercase',
                              state === 'optional'
                                ? 'bg-primary text-primary-foreground'
                                : // Quiet until the cell is hovered or focused; always shown on
                                  // touch screens, which have no hover.
                                  'text-muted-foreground/70 hover:text-foreground [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-focus-within:opacity-100 [@media(hover:hover)]:group-hover:opacity-100',
                            )}
                          >
                            {t('academics.classSubjects.optional')}
                          </button>
                        )}
                      </div>
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {dirty && (
        <div
          role="region"
          aria-label={t('common.unsavedChanges')}
          className="fixed inset-x-0 bottom-0 z-20 border-t bg-background/95 p-3 backdrop-blur md:left-(--sidebar-width)"
        >
          <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3">
            <p className="text-sm">
              {t('common.unsavedChanges')}{' '}
              <span className="text-muted-foreground">({localizeDigits(editCount, i18n.language)})</span>
            </p>
            <div className="flex gap-2">
              <Button variant="outline" disabled={saving} onClick={() => setEdits({})}>
                {t('common.discard')}
              </Button>
              <Button disabled={saving} onClick={() => void saveAll()}>
                {saving && <Loader2 className="size-4 animate-spin" aria-hidden />}
                {t('academics.classSubjects.saveChanges')}
              </Button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={blocker.status === 'blocked'}
        onOpenChange={(open) => !open && blocker.reset?.()}
        title={t('common.unsavedChanges')}
        confirmLabel={t('common.discard')}
        destructive
        onConfirm={() => blocker.proceed?.()}
      />
    </section>
  )
}
