import { CircleAlert, RotateCw } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'

type Props = {
  /** Defaults to a generic "Something went wrong". */
  title?: string
  description?: string
  /** Shows a "Try again" button, usually a query's refetch(). */
  onRetry?: () => void
}

/** Shown when loading failed (CLAUDE.md rule 5: error state with retry). */
export function ErrorState({ title, description, onRetry }: Props) {
  const { t } = useTranslation()

  return (
    <div
      role="alert"
      className="flex flex-col items-center justify-center gap-3 rounded-lg border border-destructive/30 bg-destructive/5 p-10 text-center"
    >
      <CircleAlert className="size-8 text-destructive" aria-hidden />
      <div className="space-y-1">
        <p className="font-medium">{title ?? t('common.errorTitle')}</p>
        <p className="max-w-sm text-sm text-muted-foreground">{description ?? t('common.errorHint')}</p>
      </div>
      {onRetry && (
        <Button variant="outline" size="sm" onClick={onRetry}>
          <RotateCw className="size-4" aria-hidden />
          {t('common.retry')}
        </Button>
      )}
    </div>
  )
}
