import type { FieldErrors, UseFormRegisterReturn } from 'react-hook-form'
import { useTranslation } from 'react-i18next'

import { SelectField } from '@/components/common/select-field'
import { TextField } from '@/components/common/text-field'

import { BLOOD_GROUPS, GENDERS, STUDENT_STATUSES, type StudentValues } from '../schemas'

type Props = {
  /** Registers one student field; lets the admission form nest them under "student.". */
  register: (name: keyof StudentValues) => UseFormRegisterReturn
  errors: FieldErrors<StudentValues> | undefined
  /** Admission hides the status (a new student is active). */
  showStatus?: boolean
}

/** The student's personal details, shared by the admission form and "Edit details". */
export function StudentFields({ register, errors: e, showStatus }: Props) {
  const { t } = useTranslation()
  const errors = e ?? {}
  const f = (k: string) => t(`students.fields.${k}` as never)
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          label={f('fullName')}
          autoFocus
          autoComplete="off"
          registration={register('full_name')}
          error={errors.full_name}
        />
        <TextField
          label={f('fullNameBn')}
          lang="bn"
          registration={register('full_name_bn')}
          error={errors.full_name_bn}
        />
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <SelectField
          label={f('gender')}
          placeholder={f('select')}
          options={GENDERS.map((g) => ({ value: g, label: t(`students.gender.${g}`) }))}
          error={errors.gender}
          {...register('gender')}
        />
        <TextField label={f('dob')} type="date" registration={register('date_of_birth')} error={errors.date_of_birth} />
        <SelectField
          label={f('bloodGroup')}
          placeholder={t('common.none')}
          options={BLOOD_GROUPS.map((b) => ({ value: b, label: b }))}
          error={errors.blood_group}
          {...register('blood_group')}
        />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          label={f('birthReg')}
          inputMode="numeric"
          hint={f('birthRegHint')}
          registration={register('birth_registration_no')}
          error={errors.birth_registration_no}
        />
        <TextField label={f('religion')} registration={register('religion')} error={errors.religion} />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          label={f('phone')}
          type="tel"
          inputMode="tel"
          registration={register('phone')}
          error={errors.phone}
        />
        <TextField label={f('email')} type="email" registration={register('email')} error={errors.email} />
      </div>
      <TextField
        label={f('presentAddress')}
        registration={register('present_address')}
        error={errors.present_address}
      />
      <TextField
        label={f('permanentAddress')}
        registration={register('permanent_address')}
        error={errors.permanent_address}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          label={f('admissionDate')}
          type="date"
          hint={showStatus ? undefined : f('admissionDateHint')}
          registration={register('admission_date')}
          error={errors.admission_date}
        />
        {showStatus && (
          <SelectField
            label={f('status')}
            options={STUDENT_STATUSES.map((s) => ({ value: s, label: t(`students.studentStatus.${s}`) }))}
            error={errors.status}
            {...register('status')}
          />
        )}
      </div>
    </>
  )
}
