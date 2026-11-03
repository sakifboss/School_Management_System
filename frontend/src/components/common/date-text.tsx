import { useTranslation } from 'react-i18next'

import { formatDate, formatDateTime, formatMonth } from '@/lib/format/dates'

type Props = {
  /** An API value: "2026-03-15", "2026-03" (month) or an ISO instant. */
  value: string
  variant?: 'date' | 'datetime' | 'month'
  className?: string
}

const formatters = { date: formatDate, datetime: formatDateTime, month: formatMonth }

/** A date in the UI language and Dhaka time, as a machine-readable <time>. */
export function DateText({ value, variant = 'date', className }: Props) {
  const { i18n } = useTranslation()
  return (
    <time dateTime={value} className={className}>
      {formatters[variant](value, i18n.language)}
    </time>
  )
}
