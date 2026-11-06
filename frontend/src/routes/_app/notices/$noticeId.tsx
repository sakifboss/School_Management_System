import { createFileRoute, Link, notFound } from '@tanstack/react-router'
import { Megaphone } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { EmptyState } from '@/components/common/empty-state'
import { Button } from '@/components/ui/button'
import { noticeQuery } from '@/features/notices/api'
import { NoticePage } from '@/features/notices/components/notice-page'
import { isApiError } from '@/lib/api/errors'

export const Route = createFileRoute('/_app/notices/$noticeId')({
  loader: async ({ context, params }) => {
    try {
      await context.queryClient.ensureQueryData(noticeQuery(params.noticeId))
    } catch (err) {
      // Deleted, or not on this user's board.
      if (isApiError(err) && err.status === 404) throw notFound()
      throw err
    }
  },
  notFoundComponent: NoticeNotFound,
  component: NoticePage,
})

function NoticeNotFound() {
  const { t } = useTranslation()
  return (
    <EmptyState
      icon={Megaphone}
      title={t('notices.notFound')}
      description={t('notices.notFoundHint')}
      action={
        <Button asChild variant="outline">
          <Link to="/notices">{t('notices.backToList')}</Link>
        </Button>
      }
    />
  )
}
