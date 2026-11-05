import { useTranslation } from 'react-i18next'

import { SelectField } from '@/components/common/select-field'
import { formatMonth } from '@/lib/format/dates'

export function MonthField({
  value,
  months,
  onChange,
}: {
  value: string
  months: readonly string[]
  onChange: (month: string) => void
}) {
  const { t, i18n } = useTranslation()
  const options = (months.includes(value) ? months : [value, ...months]).map((m) => ({
    value: m,
    label: formatMonth(m, i18n.language),
  }))
  return (
    <SelectField
      label={t('attendance.filters.month')}
      value={value}
      options={options}
      onChange={(e) => onChange(e.target.value)}
    />
  )
}
