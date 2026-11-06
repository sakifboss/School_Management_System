import { zodResolver } from '@hookform/resolvers/zod'
import { useQuery } from '@tanstack/react-query'
import { useEffect } from 'react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { FormDialog } from '@/components/common/form-dialog'
import { SelectField } from '@/components/common/select-field'
import { TextField } from '@/components/common/text-field'
import { classesQuery } from '@/features/academics/api'
import { fieldErrors, isApiError } from '@/lib/api/errors'
import { applyApiErrors } from '@/lib/api/form-errors'
import { parseTaka, takaInput } from '@/lib/format/money'

import {
  feeHeadsQuery,
  useCreateFeeStructure,
  useSaveFeeHead,
  useUpdateFeeStructure,
  type FeeHead,
  type FeeStructure,
} from '../api'
import { useFeesError } from '../errors'
import { FREQUENCIES, headSchema, structureSchema, type HeadValues, type StructureValues } from '../schemas'

type HeadProps = { open: boolean; onOpenChange: (open: boolean) => void; head?: FeeHead }

/** Add or rename a fee head (Tuition, Session, Exam ...). */
export function HeadDialog({ open, onOpenChange, head }: HeadProps) {
  const { t } = useTranslation()
  const save = useSaveFeeHead()
  const errs = useFeesError()
  const form = useForm<HeadValues>({ resolver: zodResolver(headSchema) })
  const { errors } = form.formState

  useEffect(() => {
    if (open) form.reset({ name: head?.name ?? '', name_bn: head?.name_bn ?? '' })
  }, [open, head, form])

  const onSubmit = form.handleSubmit(async (body) => {
    try {
      await save.mutateAsync({ id: head?.id, body })
      toast.success(t('common.saved'))
      onOpenChange(false)
    } catch (err) {
      applyApiErrors(err, form.setError, ['name', 'name_bn'], {
        fieldCodes: { duplicate: t('fees.errors.headDuplicate') },
        fallback: errs.message(err),
      })
    }
  })

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={head ? t('fees.heads.edit') : t('fees.heads.add')}
      description={head ? t('fees.heads.editHint') : undefined}
      onSubmit={onSubmit}
      pending={save.isPending}
      error={errors.root?.server?.message}
    >
      <TextField
        label={t('fees.heads.name')}
        placeholder={t('fees.heads.namePlaceholder')}
        autoFocus
        registration={form.register('name')}
        error={errors.name}
      />
      <TextField
        label={t('fees.heads.nameBn')}
        lang="bn"
        registration={form.register('name_bn')}
        error={errors.name_bn}
      />
    </FormDialog>
  )
}

type StructureProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Edit this one's amount and frequency; without it a new one is added. */
  structure?: FeeStructure
  defaultClassId?: string
}

/** A class's amount for a fee head in the active year (monthly, or once a year). */
export function StructureDialog({ open, onOpenChange, structure, defaultClassId }: StructureProps) {
  const { t } = useTranslation()
  const classes = useQuery(classesQuery)
  const heads = useQuery(feeHeadsQuery)
  const create = useCreateFeeStructure()
  const update = useUpdateFeeStructure()
  const errs = useFeesError()
  const form = useForm<StructureValues>({ resolver: zodResolver(structureSchema) })
  const { errors } = form.formState

  useEffect(() => {
    if (open)
      form.reset(
        structure
          ? {
              class_id: structure.class_id,
              fee_head_id: structure.fee_head_id,
              amount: takaInput(structure.amount_poisha),
              frequency: structure.frequency,
            }
          : { class_id: defaultClassId ?? '', fee_head_id: '', amount: '', frequency: 'monthly' },
      )
  }, [open, structure, defaultClassId, form])

  const onSubmit = form.handleSubmit(async (v) => {
    const amount_poisha = parseTaka(v.amount)!
    try {
      if (structure) await update.mutateAsync({ id: structure.id, body: { amount_poisha, frequency: v.frequency } })
      else
        await create.mutateAsync({
          class_id: v.class_id,
          fee_head_id: v.fee_head_id,
          amount_poisha,
          frequency: v.frequency,
        })
      toast.success(t('common.saved'))
      onOpenChange(false)
    } catch (err) {
      const f = fieldErrors(err)
      if (isApiError(err) && err.code === 'duplicate')
        form.setError('fee_head_id', { type: 'server', message: t('fees.errors.structureDuplicate') })
      else if (f.amount_poisha) form.setError('amount', { type: 'server', message: f.amount_poisha })
      else form.setError('root.server', { type: 'server', message: errs.message(err) })
    }
  })

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={structure ? t('fees.structures.edit') : t('fees.structures.add')}
      description={structure ? t('fees.structures.editHint') : t('fees.structures.addHint')}
      onSubmit={onSubmit}
      pending={create.isPending || update.isPending}
      error={errors.root?.server?.message}
    >
      {structure ? (
        <p className="text-sm">
          {structure.class_name} · {structure.fee_head_name}
        </p>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField
            label={t('fees.filters.class')}
            placeholder={t('fees.structures.pick')}
            options={(classes.data ?? []).map((c) => ({ value: c.id, label: c.name }))}
            error={errors.class_id}
            {...form.register('class_id')}
          />
          <SelectField
            label={t('fees.structures.head')}
            placeholder={t('fees.structures.pick')}
            options={(heads.data ?? []).map((h) => ({ value: h.id, label: h.name }))}
            error={errors.fee_head_id}
            {...form.register('fee_head_id')}
          />
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          label={t('fees.structures.amount')}
          inputMode="decimal"
          autoComplete="off"
          autoFocus={!!structure}
          registration={form.register('amount')}
          error={errors.amount}
        />
        <SelectField
          label={t('fees.structures.frequency')}
          options={FREQUENCIES.map((f) => ({ value: f, label: t(`fees.frequency.${f}`) }))}
          hint={t('fees.structures.frequencyHint')}
          {...form.register('frequency')}
        />
      </div>
    </FormDialog>
  )
}
