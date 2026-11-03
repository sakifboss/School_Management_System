import { useQuery } from '@tanstack/react-query'
import { Pencil, Plus, School, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { Can } from '@/components/common/can'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { EmptyState } from '@/components/common/empty-state'
import { ErrorState } from '@/components/common/error-state'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { useMe } from '@/features/auth/api'
import { hasPermission } from '@/lib/auth/permissions'
import { localizeDigits } from '@/lib/format/numerals'

import { classesQuery, useDeleteClass, useDeleteSection, type SchoolClass, type Section } from '../api'
import { useAcademicsError } from '../errors'
import { ClassDialog } from './class-dialog'
import { RowActions } from './row-actions'
import { SectionDialog } from './section-dialog'

export function ClassesPage() {
  const { t, i18n } = useTranslation()
  const n = (v: number) => localizeDigits(v, i18n.language)
  const classes = useQuery(classesQuery)
  const { data: me } = useMe()
  const canWrite = hasPermission(me, 'academics:write')
  const deleteClass = useDeleteClass()
  const deleteSection = useDeleteSection()
  const errs = useAcademicsError()

  const [classDialog, setClassDialog] = useState<{ klass?: SchoolClass } | null>(null)
  const [sectionDialog, setSectionDialog] = useState<{ klass: SchoolClass; section?: Section } | null>(null)
  const [deletingClass, setDeletingClass] = useState<SchoolClass | null>(null)
  const [deletingSection, setDeletingSection] = useState<Section | null>(null)

  const list = classes.data
  // A new class defaults to one level above the highest (Class 5 -> 6).
  const nextLevel = list && list.length > 0 ? Math.min(20, Math.max(...list.map((c) => c.numeric_level)) + 1) : 1

  async function confirmDelete(run: () => Promise<unknown>) {
    try {
      await run()
      toast.success(t('common.deleted'))
    } catch (err) {
      toast.error(errs.message(err))
      throw err // keep the dialog open
    }
  }

  return (
    <section className="space-y-4">
      <div className="flex justify-end">
        <Can permission="academics:write">
          <Button onClick={() => setClassDialog({})}>
            <Plus className="size-4" aria-hidden />
            {t('academics.classes.add')}
          </Button>
        </Can>
      </div>

      {classes.error ? (
        <ErrorState onRetry={() => void classes.refetch()} />
      ) : !list ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3" aria-busy="true">
          {Array.from({ length: 3 }, (_, i) => (
            <Skeleton key={i} className="h-40 rounded-xl" />
          ))}
        </div>
      ) : list.length === 0 ? (
        <EmptyState
          icon={School}
          title={t('academics.classes.emptyTitle')}
          description={t('academics.classes.emptyHint')}
        />
      ) : (
        <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {list.map((c) => (
            <li key={c.id}>
              <Card className="h-full" aria-labelledby={`class-${c.id}`}>
                <CardHeader className="flex flex-row items-start justify-between gap-2">
                  <div className="space-y-1">
                    <CardTitle id={`class-${c.id}`}>
                      <h2>{c.name}</h2>
                    </CardTitle>
                    <Badge variant="outline">{t('academics.classes.levelLabel', { level: n(c.numeric_level) })}</Badge>
                  </div>
                  {canWrite && (
                    <RowActions
                      label={c.name}
                      actions={[
                        { label: t('common.edit'), icon: Pencil, onSelect: () => setClassDialog({ klass: c }) },
                        {
                          label: t('common.delete'),
                          icon: Trash2,
                          destructive: true,
                          onSelect: () => setDeletingClass(c),
                        },
                      ]}
                    />
                  )}
                </CardHeader>
                <CardContent className="space-y-3">
                  <h3 className="text-sm font-medium text-muted-foreground">{t('academics.classes.sections')}</h3>
                  {c.sections.length === 0 ? (
                    <p className="text-sm text-muted-foreground">{t('academics.classes.noSections')}</p>
                  ) : (
                    <ul
                      className="divide-y rounded-lg border"
                      aria-label={`${c.name}: ${t('academics.classes.sections')}`}
                    >
                      {c.sections.map((s) => (
                        <li key={s.id} className="flex items-center justify-between gap-2 px-3 py-1.5 text-sm">
                          <span className="font-medium">{s.name}</span>
                          <span className="ml-auto text-muted-foreground">
                            {s.capacity === null
                              ? t('academics.classes.noLimit')
                              : t('academics.classes.capacityValue', { seats: n(s.capacity) })}
                          </span>
                          {canWrite && (
                            <RowActions
                              label={`${c.name} ${s.name}`}
                              actions={[
                                {
                                  label: t('common.edit'),
                                  icon: Pencil,
                                  onSelect: () => setSectionDialog({ klass: c, section: s }),
                                },
                                {
                                  label: t('common.delete'),
                                  icon: Trash2,
                                  destructive: true,
                                  onSelect: () => setDeletingSection(s),
                                },
                              ]}
                            />
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                  <Can permission="academics:write">
                    <Button
                      variant="outline"
                      size="sm"
                      // One explicit name ("Add section: Class 6"); a hidden span would be read differently by browsers.
                      aria-label={`${t('academics.classes.addSection')}: ${c.name}`}
                      onClick={() => setSectionDialog({ klass: c })}
                    >
                      <Plus className="size-4" aria-hidden />
                      {t('academics.classes.addSection')}
                    </Button>
                  </Can>
                </CardContent>
              </Card>
            </li>
          ))}
        </ul>
      )}

      <ClassDialog
        open={classDialog !== null}
        onOpenChange={(o) => !o && setClassDialog(null)}
        klass={classDialog?.klass}
        nextLevel={nextLevel}
      />
      <SectionDialog
        open={sectionDialog !== null}
        onOpenChange={(o) => !o && setSectionDialog(null)}
        klass={sectionDialog?.klass ?? null}
        section={sectionDialog?.section}
      />
      <ConfirmDialog
        open={deletingClass !== null}
        onOpenChange={(o) => !o && setDeletingClass(null)}
        title={t('academics.classes.deleteTitle', { name: deletingClass?.name ?? '' })}
        description={t('academics.years.deleteHint')}
        confirmLabel={t('common.delete')}
        destructive
        onConfirm={() => confirmDelete(() => deleteClass.mutateAsync(deletingClass!.id))}
      />
      <ConfirmDialog
        open={deletingSection !== null}
        onOpenChange={(o) => !o && setDeletingSection(null)}
        title={t('academics.classes.deleteSectionTitle', { name: deletingSection?.name ?? '' })}
        description={t('academics.years.deleteHint')}
        confirmLabel={t('common.delete')}
        destructive
        onConfirm={() => confirmDelete(() => deleteSection.mutateAsync(deletingSection!.id))}
      />
    </section>
  )
}
