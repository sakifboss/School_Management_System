import { useBlocker } from '@tanstack/react-router'
import { Loader2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { localizeDigits } from '@/lib/format/numerals'

import { ConfirmDialog } from './confirm-dialog'

type SaveBarProps = {
  /** Number of unsaved changes; the bar is hidden at 0. */
  count: number
  saving: boolean
  onDiscard: () => void
  onSave: () => void
  saveLabel: string
}

/** Sticky bar at the bottom of a grid page while it has unsaved edits. */
export function SaveBar({ count, saving, onDiscard, onSave, saveLabel }: SaveBarProps) {
  const { t, i18n } = useTranslation()
  if (count === 0) return null
  return (
    <div
      role="region"
      aria-label={t('common.unsavedChanges')}
      className="fixed inset-x-0 bottom-0 z-20 border-t bg-background/95 p-3 backdrop-blur md:left-(--sidebar-width)"
    >
      <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3">
        <p className="text-sm">
          {t('common.unsavedChanges')}{' '}
          <span className="text-muted-foreground">({localizeDigits(count, i18n.language)})</span>
        </p>
        <div className="flex gap-2">
          <Button variant="outline" disabled={saving} onClick={onDiscard}>
            {t('common.discard')}
          </Button>
          <Button disabled={saving} onClick={onSave}>
            {saving && <Loader2 className="size-4 animate-spin" aria-hidden />}
            {saveLabel}
          </Button>
        </div>
      </div>
    </div>
  )
}

/**
 * Asks before leaving the page (in-app links, back, changing the URL's
 * filters, closing the tab) while `when()` is true. `when` must be stable
 * (useCallback) and read live state, e.g. a ref: the router calls it at
 * navigation time, after the last render may already be stale.
 */
export function LeaveGuard({ when }: { when: () => boolean }) {
  const { t } = useTranslation()
  const blocker = useBlocker({ shouldBlockFn: when, enableBeforeUnload: when, withResolver: true })
  return (
    <ConfirmDialog
      open={blocker.status === 'blocked'}
      onOpenChange={(open) => !open && blocker.reset?.()}
      title={t('common.unsavedChanges')}
      confirmLabel={t('common.discard')}
      destructive
      onConfirm={() => blocker.proceed?.()}
    />
  )
}
