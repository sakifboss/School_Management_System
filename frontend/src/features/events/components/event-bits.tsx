import { Link } from '@tanstack/react-router'
import { CalendarDays, MapPin } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { EmptyState } from '@/components/common/empty-state'
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'

import type { EventCategory, SchoolEvent } from '../api'
import { CATEGORY_STYLE, monthOf } from '../calendar'
import { useEventWhen } from '../use-event-text'

export function CategoryBadge({ category, className }: { category: EventCategory; className?: string }) {
  const { t } = useTranslation()
  return (
    <Badge variant="outline" className={cn('border', CATEGORY_STYLE[category], className)}>
      {t(`events.categories.${category}`)}
    </Badge>
  )
}

/** A short list of events (dashboards): each links to its month on the calendar. */
export function EventList({ events }: { events: SchoolEvent[] }) {
  const { t } = useTranslation()
  const when = useEventWhen()
  if (events.length === 0)
    return (
      <EmptyState
        icon={CalendarDays}
        title={t('events.upcoming.emptyTitle')}
        description={t('events.upcoming.empty')}
      />
    )
  return (
    <ul className="divide-y rounded-lg border">
      {events.map((e) => (
        <li key={e.id} className="px-4 py-2 text-sm">
          <Link
            to="/calendar"
            search={{ month: monthOf(e.start_date) }}
            className="flex flex-wrap items-start justify-between gap-2 underline-offset-4 hover:underline"
          >
            <span className="flex flex-col">
              <span className="font-medium">{e.title}</span>
              <span className="text-xs text-muted-foreground">
                {when(e)}
                {e.location && (
                  <>
                    {' · '}
                    <MapPin className="inline size-3" aria-hidden /> {e.location}
                  </>
                )}
              </span>
            </span>
            <CategoryBadge category={e.category} />
          </Link>
        </li>
      ))}
    </ul>
  )
}
