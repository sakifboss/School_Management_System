import { Loader2 } from 'lucide-react'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'

type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description?: string
  confirmLabel?: string
  /** Red confirm button for deletes and other irreversible actions. */
  destructive?: boolean
  /**
   * Runs on confirm. If it returns a promise the dialog stays open with a
   * spinner until it settles, then closes on success. On failure it stays
   * open (the caller shows the error, e.g. a toast).
   */
  onConfirm: () => void | Promise<unknown>
}

/**
 * "Are you sure?" before deleting, publishing or cancelling. Built on the
 * Radix AlertDialog: focus moves into the dialog, Esc cancels, and focus
 * returns to the button that opened it (CLAUDE.md rule 8).
 */
export function ConfirmDialog({ open, onOpenChange, title, description, confirmLabel, destructive, onConfirm }: Props) {
  const { t } = useTranslation()
  const [pending, setPending] = useState(false)
  // Radix only returns focus to an <AlertDialogTrigger>. This dialog is
  // controlled (opened from any button or menu item), so remember what had
  // focus when it opened and put focus back there on close.
  const returnFocus = useRef<HTMLElement | null>(null)

  async function confirm() {
    setPending(true)
    try {
      await onConfirm()
      onOpenChange(false)
    } catch {
      // keep the dialog open; the caller reports the error
    } finally {
      setPending(false)
    }
  }

  return (
    <AlertDialog open={open} onOpenChange={(next) => !pending && onOpenChange(next)}>
      <AlertDialogContent
        onOpenAutoFocus={() => {
          // Runs before focus moves into the dialog, so this is the opener.
          returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
        }}
        onCloseAutoFocus={(e) => {
          const el = returnFocus.current
          if (el?.isConnected) {
            e.preventDefault()
            el.focus()
          }
        }}
      >
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          {description && <AlertDialogDescription>{description}</AlertDialogDescription>}
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>{t('common.cancel')}</AlertDialogCancel>
          {/* A plain Button, not AlertDialogAction: Action would close the
              dialog immediately, before the async work finishes. */}
          <Button variant={destructive ? 'destructive' : 'default'} disabled={pending} onClick={() => void confirm()}>
            {pending && <Loader2 className="size-4 animate-spin" aria-hidden />}
            {confirmLabel ?? t('common.confirm')}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
