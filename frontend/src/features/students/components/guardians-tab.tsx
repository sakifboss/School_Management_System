import { zodResolver } from '@hookform/resolvers/zod'
import { KeyRound, Phone, Plus, Star, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Controller, useForm, useWatch, type FieldErrors } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { z } from 'zod'

import { Can } from '@/components/common/can'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { FormAlert } from '@/components/common/form-alert'
import { FormDialog } from '@/components/common/form-dialog'
import { SelectField } from '@/components/common/select-field'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { useMe } from '@/features/auth/api'
import { fieldErrors, isApiError } from '@/lib/api/errors'
import { hasPermission } from '@/lib/auth/permissions'

import { guardianEntry, newGuardianEntry } from '../admission-schema'
import {
  useLinkGuardian,
  useSetPrimaryGuardian,
  useUnlinkGuardian,
  type LinkedGuardian,
  type StudentProfile,
} from '../api'
import { useStudentsError } from '../errors'
import { emptyGuardian, RELATIONS, toGuardianInput, type GuardianValues } from '../schemas'
import { GuardianAccountDialog } from './guardian-account-dialog'
import { GuardianFields } from './guardian-fields'
import { GuardianPicker } from './guardian-picker'

export function GuardiansTab({ student }: { student: StudentProfile }) {
  const { t } = useTranslation()
  const { data: me } = useMe()
  const canWrite = hasPermission(me, 'students:write')
  const primary = useSetPrimaryGuardian(student.id)
  const unlink = useUnlinkGuardian(student.id)
  const errs = useStudentsError()
  const [adding, setAdding] = useState(false)
  const [removing, setRemoving] = useState<LinkedGuardian | null>(null)
  const [login, setLogin] = useState<LinkedGuardian | null>(null)

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">{t('students.profile.primaryHint')}</p>
        <Can permission="students:write">
          <Button onClick={() => setAdding(true)}>
            <Plus className="size-4" aria-hidden />
            {t('students.profile.linkGuardian')}
          </Button>
        </Can>
      </div>
      <ul className="grid gap-4 md:grid-cols-2">
        {student.guardians.map((g) => (
          <li key={g.id}>
            <Card className="h-full">
              <CardContent className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-medium">{g.full_name}</h3>
                  <Badge variant="outline">{t(`students.relation.${g.relation as (typeof RELATIONS)[number]}`)}</Badge>
                  {g.is_primary && <Badge>{t('students.profile.primary')}</Badge>}
                  {g.has_login && <Badge variant="secondary">{t('students.profile.hasLogin')}</Badge>}
                </div>
                {g.full_name_bn && (
                  <p className="text-sm text-muted-foreground" lang="bn">
                    {g.full_name_bn}
                  </p>
                )}
                <p className="flex items-center gap-1 text-sm">
                  <Phone className="size-3.5 text-muted-foreground" aria-hidden />
                  <a href={`tel:${g.phone}`} className="underline-offset-4 hover:underline">
                    {g.phone}
                  </a>
                </p>
                {canWrite && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {!g.is_primary && (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={primary.isPending}
                        onClick={() =>
                          primary.mutate(g.id, {
                            onSuccess: () => toast.success(t('common.saved')),
                            onError: (err) => toast.error(errs.message(err)),
                          })
                        }
                        aria-label={`${t('students.profile.makePrimary')}: ${g.full_name}`}
                      >
                        <Star className="size-4" aria-hidden />
                        {t('students.profile.makePrimary')}
                      </Button>
                    )}
                    {!g.has_login && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setLogin(g)}
                        aria-label={`${t('students.profile.createLogin')}: ${g.full_name}`}
                      >
                        <KeyRound className="size-4" aria-hidden />
                        {t('students.profile.createLogin')}
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="outline"
                      className="text-destructive"
                      onClick={() => setRemoving(g)}
                      aria-label={`${t('common.delete')}: ${g.full_name}`}
                    >
                      <Trash2 className="size-4" aria-hidden />
                      {t('common.delete')}
                    </Button>
                  </div>
                )}
              </CardContent>
            </Card>
          </li>
        ))}
      </ul>

      <LinkGuardianDialog open={adding} onOpenChange={setAdding} studentId={student.id} />
      {login && (
        <GuardianAccountDialog
          open
          onOpenChange={(o) => !o && setLogin(null)}
          studentId={student.id}
          guardian={login}
        />
      )}
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(o) => !o && setRemoving(null)}
        title={t('students.profile.removeGuardianTitle', { name: removing?.full_name ?? '' })}
        confirmLabel={t('common.delete')}
        destructive
        onConfirm={async () => {
          try {
            await unlink.mutateAsync(removing!.id)
            toast.success(t('common.deleted'))
          } catch (err) {
            toast.error(errs.message(err)) // e.g. last_guardian
            throw err
          }
        }}
      />
    </section>
  )
}

const linkSchema = z.object({ entry: guardianEntry, is_primary: z.boolean() })
type LinkValues = z.infer<typeof linkSchema>

function LinkGuardianDialog({
  open,
  onOpenChange,
  studentId,
}: {
  open: boolean
  onOpenChange: (o: boolean) => void
  studentId: string
}) {
  const { t } = useTranslation()
  const { data: me } = useMe()
  const canSearch = hasPermission(me, 'sections:all')
  const link = useLinkGuardian(studentId)
  const errs = useStudentsError()
  const [takenBy, setTakenBy] = useState<string | null>(null)
  const form = useForm<LinkValues>({ resolver: zodResolver(linkSchema) })
  const { errors } = form.formState
  const mode = useWatch({ control: form.control, name: 'entry.mode' })

  useEffect(() => {
    if (open) form.reset({ entry: newGuardianEntry('mother'), is_primary: false })
  }, [open, form])
  // Clear the "phone taken" note when the dialog closes (not in an effect).
  function change(next: boolean) {
    if (!next) setTakenBy(null)
    onOpenChange(next)
  }

  const onSubmit = form.handleSubmit(async ({ entry, is_primary }) => {
    try {
      await link.mutateAsync({
        ...(entry.mode === 'existing'
          ? { guardian_id: entry.guardian_id }
          : { guardian: toGuardianInput({ ...emptyGuardian, ...entry.guardian }) }),
        relation: entry.relation,
        is_primary,
      })
      toast.success(t('common.saved'))
      change(false)
    } catch (err) {
      if (isApiError(err) && err.code === 'guardian_phone_taken') {
        setTakenBy(String(err.details.existing_guardian_id ?? ''))
        form.setError('entry.guardian.phone', { type: 'server', message: t('students.admission.phoneTaken') })
        return
      }
      const fields = fieldErrors(err)
      for (const [k, message] of Object.entries(fields)) {
        form.setError(`entry.guardian.${k.replace(/^guardian\./, '')}` as never, { type: 'server', message })
      }
      if (Object.keys(fields).length === 0) form.setError('root.server', { type: 'server', message: errs.message(err) })
    }
  })

  return (
    <FormDialog
      open={open}
      onOpenChange={change}
      title={t('students.profile.linkTitle')}
      onSubmit={onSubmit}
      pending={link.isPending}
      error={errors.root?.server?.message}
    >
      {canSearch && (
        <fieldset className="flex flex-wrap gap-4 text-sm">
          <legend className="sr-only">{t('students.profile.linkTitle')}</legend>
          {(['new', 'existing'] as const).map((m) => (
            <label key={m} className="flex items-center gap-2">
              <input type="radio" value={m} {...form.register('entry.mode')} className="size-4 accent-primary" />
              {m === 'new' ? t('students.admission.newGuardian') : t('students.admission.existingGuardian')}
            </label>
          ))}
        </fieldset>
      )}
      {mode === 'existing' ? (
        <Controller
          control={form.control}
          name="entry.guardian_id"
          render={({ field, fieldState }) => (
            <GuardianPicker value={field.value} onChange={field.onChange} invalid={!!fieldState.error} />
          )}
        />
      ) : (
        <>
          {takenBy && (
            <FormAlert>
              <p>{t('students.admission.phoneTaken')}</p>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="mt-2"
                onClick={() => {
                  form.setValue('entry.mode', 'existing')
                  form.setValue('entry.guardian_id', takenBy)
                  form.clearErrors()
                  setTakenBy(null)
                }}
              >
                {t('students.admission.useExisting')}
              </Button>
            </FormAlert>
          )}
          <GuardianFields
            register={(name) => form.register(`entry.guardian.${name}`)}
            errors={errors.entry?.guardian as FieldErrors<GuardianValues> | undefined}
          />
        </>
      )}
      <SelectField
        label={t('students.fields.relation')}
        options={RELATIONS.map((r) => ({ value: r, label: t(`students.relation.${r}`) }))}
        {...form.register('entry.relation')}
      />
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" {...form.register('is_primary')} className="size-4 accent-primary" />
        {t('students.fields.primary')}
      </label>
    </FormDialog>
  )
}
