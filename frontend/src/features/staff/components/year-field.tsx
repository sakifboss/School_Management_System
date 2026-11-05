import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'

import { SelectField } from '@/components/common/select-field'
import { yearsQuery } from '@/features/academics/api'

type Props = { value: string | undefined; onChange: (yearId: string | undefined) => void }

/** Academic year filter; empty means the active year (the API's default). */
export function YearField({ value, onChange }: Props) {
  const { t } = useTranslation()
  const years = useQuery(yearsQuery)
  return (
    <SelectField
      label={t('staff.assignments.year')}
      value={value ?? ''}
      placeholder={years.data?.find((y) => y.is_active)?.name ?? t('staff.assignments.activeYear')}
      options={(years.data ?? []).filter((y) => !y.is_active).map((y) => ({ value: y.id, label: y.name }))}
      onChange={(e) => onChange(e.target.value || undefined)}
    />
  )
}
