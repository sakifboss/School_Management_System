import { zodResolver } from '@hookform/resolvers/zod'
import { useQuery } from '@tanstack/react-query'
import { getRouteApi } from '@tanstack/react-router'
import { FilePlus2, Loader2, Pencil, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { EmptyState } from '@/components/common/empty-state'
import { ErrorState } from '@/components/common/error-state'
import { FormAlert } from '@/components/common/form-alert'
import { MoneyText } from '@/components/common/money-text'
import { SelectField } from '@/components/common/select-field'
import { TextField } from '@/components/common/text-field'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { classesQuery } from '@/features/academics/api'
import { intInput } from '@/features/academics/schemas'
import { useActiveYearMonths } from '@/features/attendance/use-active-year-months'
import { fieldErrors } from '@/lib/api/errors'
import { formatMonth } from '@/lib/format/dates'
import { localizeDigits } from '@/lib/format/numerals'

import {
  feeHeadsQuery,
  feeStructuresQuery,
  useDeleteFeeHead,
  useDeleteFeeStructure,
  useGenerateInvoices,
  type FeeHead,
  type FeeStructure,
} from '../api'
import { useFeesError } from '../errors'
import { generateSchema, type GenerateValues } from '../schemas'
import { HeadDialog, StructureDialog } from './setup-dialogs'

const route = getRouteApi('/_app/fees/setup')

/** /fees/setup?class_id=: fee heads, the amounts per class, and generating a month's invoices. */
export function SetupPage() {
  return (
    <div className="space-y-8">
      <GenerateSection />
      <StructuresSection />
      <HeadsSection />
    </div>
  )
}

function HeadsSection() {
  const { t } = useTranslation()
  const heads = useQuery(feeHeadsQuery)
  const remove = useDeleteFeeHead()
  const errs = useFeesError()
  const [editing, setEditing] = useState<FeeHead | 'new' | null>(null)
  const [deleting, setDeleting] = useState<FeeHead | null>(null)

  return (
    <section className="space-y-3" aria-labelledby="fee-heads">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 id="fee-heads" className="font-medium">
            {t('fees.heads.title')}
          </h2>
          <p className="text-sm text-muted-foreground">{t('fees.heads.hint')}</p>
        </div>
        <Button variant="outline" onClick={() => setEditing('new')}>
          <Plus className="size-4" aria-hidden />
          {t('fees.heads.add')}
        </Button>
      </div>
      {heads.error ? (
        <ErrorState onRetry={() => void heads.refetch()} />
      ) : heads.isPending ? (
        <Skeleton className="h-32 w-full rounded-lg" aria-busy="true" />
      ) : heads.data.length === 0 ? (
        <EmptyState title={t('fees.heads.emptyTitle')} description={t('fees.heads.empty')} />
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <Table aria-label={t('fees.heads.title')}>
            <TableHeader>
              <TableRow className="bg-muted/50">
                <TableHead>{t('fees.heads.name')}</TableHead>
                <TableHead>{t('fees.heads.nameBn')}</TableHead>
                <TableHead>
                  <span className="sr-only">{t('common.actions')}</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {heads.data.map((h) => (
                <TableRow key={h.id}>
                  <TableCell className="font-medium">{h.name}</TableCell>
                  <TableCell lang="bn">{h.name_bn || t('common.none')}</TableCell>
                  <TableCell className="text-right">
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={t('fees.heads.editOf', { name: h.name })}
                      onClick={() => setEditing(h)}
                    >
                      <Pencil className="size-4" aria-hidden />
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-destructive"
                      aria-label={t('fees.heads.deleteOf', { name: h.name })}
                      onClick={() => setDeleting(h)}
                    >
                      <Trash2 className="size-4" aria-hidden />
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      <HeadDialog
        open={editing !== null}
        onOpenChange={(o) => !o && setEditing(null)}
        head={editing === 'new' || editing === null ? undefined : editing}
      />
      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(o) => !o && setDeleting(null)}
        title={t('fees.heads.deleteTitle', { name: deleting?.name ?? '' })}
        description={t('fees.heads.deleteHint')}
        confirmLabel={t('common.delete')}
        destructive
        onConfirm={async () => {
          try {
            await remove.mutateAsync(deleting!.id)
            toast.success(t('common.deleted'))
          } catch (err) {
            toast.error(errs.message(err))
            throw err
          }
        }}
      />
    </section>
  )
}

function StructuresSection() {
  const { t } = useTranslation()
  const search = route.useSearch()
  const navigate = route.useNavigate()
  const classes = useQuery(classesQuery)
  const structures = useQuery(feeStructuresQuery(search.class_id ? { class_id: search.class_id } : {}))
  const remove = useDeleteFeeStructure()
  const errs = useFeesError()
  const [editing, setEditing] = useState<FeeStructure | 'new' | null>(null)
  const [deleting, setDeleting] = useState<FeeStructure | null>(null)

  return (
    <section className="space-y-3" aria-labelledby="fee-structures">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 id="fee-structures" className="font-medium">
            {t('fees.structures.title')}
          </h2>
          <p className="text-sm text-muted-foreground">{t('fees.structures.hint')}</p>
        </div>
        <Button variant="outline" onClick={() => setEditing('new')}>
          <Plus className="size-4" aria-hidden />
          {t('fees.structures.add')}
        </Button>
      </div>
      <div className="max-w-xs">
        <SelectField
          label={t('fees.filters.class')}
          value={search.class_id ?? ''}
          placeholder={t('fees.filters.allClasses')}
          options={(classes.data ?? []).map((c) => ({ value: c.id, label: c.name }))}
          onChange={(e) => void navigate({ to: '.', search: { class_id: e.target.value || undefined } })}
        />
      </div>
      {structures.error ? (
        <ErrorState description={errs.message(structures.error)} onRetry={() => void structures.refetch()} />
      ) : structures.isPending ? (
        <Skeleton className="h-40 w-full rounded-lg" aria-busy="true" />
      ) : structures.data.length === 0 ? (
        <EmptyState title={t('fees.structures.emptyTitle')} description={t('fees.structures.empty')} />
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <Table aria-label={t('fees.structures.title')}>
            <TableHeader>
              <TableRow className="bg-muted/50">
                <TableHead>{t('fees.filters.class')}</TableHead>
                <TableHead>{t('fees.structures.head')}</TableHead>
                <TableHead>{t('fees.structures.frequency')}</TableHead>
                <TableHead className="text-right">{t('fees.structures.amount')}</TableHead>
                <TableHead>
                  <span className="sr-only">{t('common.actions')}</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {structures.data.map((s) => (
                <TableRow key={s.id}>
                  <TableCell>{s.class_name}</TableCell>
                  <TableCell className="font-medium">{s.fee_head_name}</TableCell>
                  <TableCell>{t(`fees.frequency.${s.frequency}`)}</TableCell>
                  <TableCell className="text-right">
                    <MoneyText poisha={s.amount_poisha} />
                  </TableCell>
                  <TableCell className="text-right">
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={t('fees.structures.editOf', { name: `${s.class_name} · ${s.fee_head_name}` })}
                      onClick={() => setEditing(s)}
                    >
                      <Pencil className="size-4" aria-hidden />
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-destructive"
                      aria-label={t('fees.structures.deleteOf', { name: `${s.class_name} · ${s.fee_head_name}` })}
                      onClick={() => setDeleting(s)}
                    >
                      <Trash2 className="size-4" aria-hidden />
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      <StructureDialog
        open={editing !== null}
        onOpenChange={(o) => !o && setEditing(null)}
        structure={editing === 'new' || editing === null ? undefined : editing}
        defaultClassId={search.class_id}
      />
      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(o) => !o && setDeleting(null)}
        title={t('fees.structures.deleteTitle', {
          name: deleting ? `${deleting.class_name} · ${deleting.fee_head_name}` : '',
        })}
        description={t('fees.structures.deleteHint')}
        confirmLabel={t('common.delete')}
        destructive
        onConfirm={async () => {
          try {
            await remove.mutateAsync(deleting!.id)
            toast.success(t('common.deleted'))
          } catch (err) {
            toast.error(errs.message(err))
            throw err
          }
        }}
      />
    </section>
  )
}

function GenerateSection() {
  const { t, i18n } = useTranslation()
  const n = (v: number) => localizeDigits(v, i18n.language)
  const months = useActiveYearMonths()
  const classes = useQuery(classesQuery)
  const generate = useGenerateInvoices()
  const errs = useFeesError()
  const form = useForm<GenerateValues>({
    resolver: zodResolver(generateSchema),
    defaultValues: { month: months[0], class_id: '', due_day: 10 },
  })
  const { errors, isSubmitting } = form.formState

  const onSubmit = form.handleSubmit(async (v) => {
    try {
      // The result stays on the card (role=status), so no toast.
      await generate.mutateAsync({
        month: v.month,
        due_day: v.due_day,
        ...(v.class_id ? { class_id: v.class_id } : {}),
      })
    } catch (err) {
      const f = fieldErrors(err)
      if (f.month) form.setError('month', { type: 'server', message: f.month })
      else if (f.due_day) form.setError('due_day', { type: 'server', message: f.due_day })
      else form.setError('root.server', { type: 'server', message: errs.message(err) })
    }
  })

  const result = generate.data
  return (
    <section aria-labelledby="fee-generate">
      <Card>
        <CardContent className="space-y-4">
          <div>
            <h2 id="fee-generate" className="font-medium">
              {t('fees.generate.title')}
            </h2>
            <p className="text-sm text-muted-foreground">{t('fees.generate.hint')}</p>
          </div>
          <form onSubmit={onSubmit} noValidate className="space-y-4">
            {errors.root?.server?.message && <FormAlert>{errors.root.server.message}</FormAlert>}
            <div className="grid gap-4 sm:grid-cols-3">
              <SelectField
                label={t('fees.filters.month')}
                options={months.map((m) => ({ value: m, label: formatMonth(m, i18n.language) }))}
                error={errors.month}
                {...form.register('month')}
              />
              <SelectField
                label={t('fees.filters.class')}
                placeholder={t('fees.filters.allClasses')}
                options={(classes.data ?? []).map((c) => ({ value: c.id, label: c.name }))}
                {...form.register('class_id')}
              />
              <TextField
                label={t('fees.generate.dueDay')}
                type="number"
                inputMode="numeric"
                min={1}
                max={28}
                hint={t('fees.generate.dueDayHint')}
                registration={form.register('due_day', intInput)}
                error={errors.due_day}
                errorValues={{ min: 1, max: 28 }}
              />
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <Button type="submit" disabled={isSubmitting}>
                {isSubmitting ? (
                  <Loader2 className="size-4 animate-spin" aria-hidden />
                ) : (
                  <FilePlus2 className="size-4" aria-hidden />
                )}
                {t('fees.generate.button')}
              </Button>
              {result && (
                <p className="text-sm" role="status">
                  {t('fees.generate.result', {
                    month: formatMonth(result.month, i18n.language),
                    created: n(result.created),
                    skipped: n(result.skipped),
                    none: n(result.no_fees),
                  })}
                </p>
              )}
            </div>
          </form>
        </CardContent>
      </Card>
    </section>
  )
}
