import { useTranslation } from 'react-i18next'

import { formatTaka } from '@/lib/format/money'
import { cn } from '@/lib/utils'

type Props = {
  /** Integer poisha, straight from the API (e.g. amount_poisha). */
  poisha: number
  className?: string
}

/** Shows money in the UI language: ৳12,34,567.50 / ৳১২,৩৪,৫৬৭.৫০. */
export function MoneyText({ poisha, className }: Props) {
  const { i18n } = useTranslation()
  return (
    <span className={cn('tabular-nums', poisha < 0 && 'text-destructive', className)}>
      {formatTaka(poisha, i18n.language)}
    </span>
  )
}
