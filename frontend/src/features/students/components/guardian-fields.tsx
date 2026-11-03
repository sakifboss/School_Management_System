import type { FieldErrors, UseFormRegisterReturn } from 'react-hook-form'
import { useTranslation } from 'react-i18next'

import { TextField } from '@/components/common/text-field'

import type { GuardianValues } from '../schemas'

type Props = {
  /** Registers one guardian field (lets callers nest them, e.g. "guardians.0.guardian."). */
  register: (name: keyof GuardianValues) => UseFormRegisterReturn
  errors: FieldErrors<GuardianValues> | undefined
}

/** A new guardian's details; shared by the admission form and "Add guardian". */
export function GuardianFields({ register, errors: e }: Props) {
  const { t } = useTranslation()
  const errors = e ?? {}
  const f = (k: string) => t(`students.fields.${k}` as never)
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label={f('guardianName')} registration={register('full_name')} error={errors.full_name} />
        <TextField
          label={f('guardianNameBn')}
          lang="bn"
          registration={register('full_name_bn')}
          error={errors.full_name_bn}
        />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          label={f('guardianPhone')}
          type="tel"
          inputMode="tel"
          hint={f('guardianPhoneHint')}
          registration={register('phone')}
          error={errors.phone}
        />
        <TextField label={f('email')} type="email" registration={register('email')} error={errors.email} />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label={f('occupation')} registration={register('occupation')} error={errors.occupation} />
        <TextField label={f('nid')} inputMode="numeric" registration={register('nid')} error={errors.nid} />
      </div>
      <TextField label={f('address')} registration={register('address')} error={errors.address} />
    </>
  )
}
