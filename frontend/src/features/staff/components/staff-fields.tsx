import type { FieldErrors, UseFormRegister } from 'react-hook-form'
import { useTranslation } from 'react-i18next'

import { SelectField } from '@/components/common/select-field'
import { TextField } from '@/components/common/text-field'

import { STAFF_GENDERS, STAFF_STATUSES, STAFF_TYPES, type StaffValues } from '../schemas'

type Props = {
  register: UseFormRegister<StaffValues>
  errors: FieldErrors<StaffValues>
  /** A new person is active; status is only changed when editing. */
  showStatus?: boolean
}

/** A staff member's details, shared by "Add staff" and "Edit details". */
export function StaffFields({ register, errors, showStatus }: Props) {
  const { t } = useTranslation()
  const f = (k: string) => t(`staff.fields.${k}` as never)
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
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          label={f('employeeCode')}
          autoComplete="off"
          hint={f('employeeCodeHint')}
          registration={register('employee_code')}
          error={errors.employee_code}
        />
        <SelectField
          label={f('gender')}
          placeholder={f('select')}
          options={STAFF_GENDERS.map((g) => ({ value: g, label: t(`students.gender.${g}`) }))}
          error={errors.gender}
          {...register('gender')}
        />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField
          label={f('staffType')}
          options={STAFF_TYPES.map((s) => ({ value: s, label: t(`staff.types.${s}`) }))}
          hint={f('staffTypeHint')}
          error={errors.staff_type}
          {...register('staff_type')}
        />
        <TextField label={f('designation')} registration={register('designation')} error={errors.designation} />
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
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          label={f('joiningDate')}
          type="date"
          registration={register('joining_date')}
          error={errors.joining_date}
        />
        <TextField label={f('dob')} type="date" registration={register('date_of_birth')} error={errors.date_of_birth} />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label={f('nid')} inputMode="numeric" registration={register('nid')} error={errors.nid} />
        <TextField label={f('qualification')} registration={register('qualification')} error={errors.qualification} />
      </div>
      <TextField label={f('address')} registration={register('address')} error={errors.address} />
      {showStatus && (
        <SelectField
          label={f('status')}
          options={STAFF_STATUSES.map((s) => ({ value: s, label: t(`staff.statuses.${s}`) }))}
          hint={f('statusHint')}
          error={errors.status}
          {...register('status')}
        />
      )}
    </>
  )
}
