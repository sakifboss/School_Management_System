import { Link } from '@tanstack/react-router'
import { Megaphone, Paperclip, Pin } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { DateText } from '@/components/common/date-text'
import { EmptyState } from '@/components/common/empty-state'
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'

import type { Notice } from '../api'

const STATE_STYLE: Record<Notice['state'], string> = {
  active: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-500/15 dark:text-emerald-200',
  scheduled: 'bg-sky-100 text-sky-900 dark:bg-sky-500/15 dark:text-sky-200',
  expired: '',
}

export function NoticeStateBadge({ state }: { state: Notice['state'] }) {
  const { t } = useTranslation()
  return (
    <Badge variant={state === 'expired' ? 'outline' : 'default'} className={cn(STATE_STYLE[state])}>
      {t(`notices.state.${state}`)}
    </Badge>
  )
}

/** A short list of notices for dashboards and the board (newest / pinned first, as the API sends them). */
export function NoticeList({ notices, emptyHint }: { notices: Notice[]; emptyHint?: string }) {
  const { t } = useTranslation()
  if (notices.length === 0)
    return (
      <EmptyState
        icon={Megaphone}
        title={t('notices.board.emptyTitle')}
        description={emptyHint ?? t('notices.board.empty')}
      />
    )
  return (
    <ul className="divide-y rounded-lg border">
      {notices.map((n) => (
        <li key={n.id} className="px-4 py-3">
          <div className="flex items-start justify-between gap-3">
            <Link
              to="/notices/$noticeId"
              params={{ noticeId: n.id }}
              className="font-medium underline-offset-4 hover:underline"
            >
              {n.is_pinned && <Pin className="mr-1 inline size-3.5 text-amber-600" aria-label={t('notices.pinned')} />}
              {n.title}
            </Link>
            <span className="shrink-0 text-xs text-muted-foreground">
              <DateText value={n.publish_at} />
            </span>
          </div>
          {n.body && <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">{n.body}</p>}
          {n.attachments.length > 0 && (
            <p className="mt-1 inline-flex items-center gap-1 text-xs text-muted-foreground">
              <Paperclip className="size-3" aria-hidden />
              {t('notices.attachments.count', { files: n.attachments.length })}
            </p>
          )}
        </li>
      ))}
    </ul>
  )
}
