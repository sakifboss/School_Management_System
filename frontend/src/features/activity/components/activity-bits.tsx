import { History } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { DateText } from '@/components/common/date-text'
import { EmptyState } from '@/components/common/empty-state'
import { MoneyText } from '@/components/common/money-text'

import type { ActivityItem } from '../api'
import { actionKey, amountOf, subjectOf } from '../sentence'

/** "Nasrin Akter collected a payment · R-2026-0007 · ৳1,200". */
export function ActivitySentence({ item }: { item: ActivityItem }) {
  const { t } = useTranslation()
  const key = actionKey(item)
  const subject = subjectOf(item)
  const amount = amountOf(item)
  return (
    <span>
      <span className="font-medium">{item.actor?.full_name ?? t('activity.system')}</span>{' '}
      {key ? t(`activity.actions.${key}`) : t('activity.actions.other', { action: item.action })}
      {subject && <span className="text-muted-foreground"> · {subject}</span>}
      {amount !== null && (
        <>
          <span className="text-muted-foreground"> · </span>
          <MoneyText poisha={amount} />
        </>
      )}
    </span>
  )
}

/** The newest few changes (admin dashboard). */
export function ActivityList({ items }: { items: ActivityItem[] }) {
  const { t } = useTranslation()
  if (items.length === 0)
    return <EmptyState icon={History} title={t('activity.emptyTitle')} description={t('activity.empty')} />
  return (
    <ul className="divide-y rounded-lg border">
      {items.map((a) => (
        <li key={a.id} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 px-4 py-2 text-sm">
          <ActivitySentence item={a} />
          <DateText value={a.created_at} variant="datetime" className="text-xs text-muted-foreground" />
        </li>
      ))}
    </ul>
  )
}
