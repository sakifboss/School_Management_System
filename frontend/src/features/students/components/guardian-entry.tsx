import { X } from 'lucide-react'
import { Controller, useFormContext, useWatch } from 'react-hook-form'
import { useTranslation } from 'react-i18next'

import { FormAlert } from '@/components/common/form-alert'
import { SelectField } from '@/components/common/select-field'
import { TextField } from '@/components/common/text-field'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { localizeDigits } from '@/lib/format/numerals'

import type { AdmissionValues } from '../admission-schema'
import { RELATIONS } from '../schemas'
import { GuardianPicker } from './guardian-picker'

type Props = {
  index: number
  canRemove: boolean
  onRemove: () => void
  /** Existing guardians can be searched only with the guardian directory (sections:all). */
  canSearch: boolean
  /** Set when the API said this phone is already registered. */
  phoneTakenBy?: string
  onUseExisting: (guardianId: string) => void
}

/** One guardian on the admission form. */
export function GuardianEntry({ index, canRemove, onRemove, canSearch, phoneTakenBy, onUseExisting }: Props) {
  const { t, i18n } = useTranslation()
  const { register, control, formState } = useFormContext<AdmissionValues>()
  const mode = useWatch({ control, name: `guardians.${index}.mode` })
  const errors = formState.errors.guardians?.[index]
  const g = errors?.guardian
  const f = (k: string) => t(`students.fields.${k}` as never)
  const title = t('students.admission.guardianN', { n: localizeDigits(index + 1, i18n.language) })

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <CardTitle>
          <h3>{title}</h3>
        </CardTitle>
        {canRemove && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={onRemove}
            aria-label={`${t('students.admission.removeGuardian')}: ${title}`}
          >
            <X className="size-4" />
          </Button>
        )}
      </CardHeader>
      <CardContent className="space-y-4">
        {canSearch && (
          <fieldset className="flex flex-wrap gap-4 text-sm">
            <legend className="sr-only">{title}</legend>
            {(['new', 'existing'] as const).map((m) => (
              <label key={m} className="flex items-center gap-2">
                <input
                  type="radio"
                  value={m}
                  {...register(`guardians.${index}.mode`)}
                  className="size-4 accent-primary"
                />
                {m === 'new' ? t('students.admission.newGuardian') : t('students.admission.existingGuardian')}
              </label>
            ))}
          </fieldset>
        )}

        {mode === 'existing' ? (
          <Controller
            control={control}
            name={`guardians.${index}.guardian_id`}
            render={({ field, fieldState }) => (
              <GuardianPicker value={field.value} onChange={field.onChange} invalid={!!fieldState.error} />
            )}
          />
        ) : (
          <>
            {phoneTakenBy && (
              <FormAlert>
                <p>{t('students.admission.phoneTaken')}</p>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="mt-2"
                  onClick={() => onUseExisting(phoneTakenBy)}
                >
                  {t('students.admission.useExisting')}
                </Button>
              </FormAlert>
            )}
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField
                label={f('guardianName')}
                registration={register(`guardians.${index}.guardian.full_name`)}
                error={g?.full_name}
              />
              <TextField
                label={f('guardianNameBn')}
                lang="bn"
                registration={register(`guardians.${index}.guardian.full_name_bn`)}
                error={g?.full_name_bn}
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField
                label={f('guardianPhone')}
                type="tel"
                inputMode="tel"
                hint={f('guardianPhoneHint')}
                registration={register(`guardians.${index}.guardian.phone`)}
                error={g?.phone}
              />
              <TextField
                label={f('email')}
                type="email"
                registration={register(`guardians.${index}.guardian.email`)}
                error={g?.email}
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField
                label={f('occupation')}
                registration={register(`guardians.${index}.guardian.occupation`)}
                error={g?.occupation}
              />
              <TextField
                label={f('nid')}
                inputMode="numeric"
                registration={register(`guardians.${index}.guardian.nid`)}
                error={g?.nid}
              />
            </div>
            <TextField
              label={f('address')}
              registration={register(`guardians.${index}.guardian.address`)}
              error={g?.address}
            />
          </>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField
            label={f('relation')}
            options={RELATIONS.map((r) => ({ value: r, label: t(`students.relation.${r}`) }))}
            error={errors?.relation}
            {...register(`guardians.${index}.relation`)}
          />
          <Controller
            control={control}
            name="primary"
            render={({ field }) => (
              <label className="flex items-center gap-2 self-end pb-1.5 text-sm">
                <input
                  type="radio"
                  name={field.name}
                  checked={field.value === index}
                  onChange={() => field.onChange(index)}
                  className="size-4 accent-primary"
                />
                {f('primary')}
              </label>
            )}
          />
        </div>
      </CardContent>
    </Card>
  )
}
