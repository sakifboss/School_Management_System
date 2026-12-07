import { useQuery } from '@tanstack/react-query'
import { Siren } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { ErrorState } from '@/components/common/error-state'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { useMe } from '@/features/auth/api'
import { hasPermission } from '@/lib/auth/permissions'

import { emergencyQuery } from '../api'
import { EmergencyNumbers, EmergencySkeleton } from './emergency-bits'

/**
 * The emergency numbers in a side sheet. `open`/`onOpenChange` are
 * controlled so the topbar button and the dashboard card's "see all" can
 * both open it. The list loads only while the sheet is open.
 */
export function EmergencySheet({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { t } = useTranslation()
  const q = useQuery({ ...emergencyQuery, enabled: open })
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-md">
        <SheetHeader>
          <SheetTitle>{t('emergency.title')}</SheetTitle>
          <SheetDescription>{t('emergency.hint')}</SheetDescription>
        </SheetHeader>
        <div className="px-4 pb-6">
          {q.isPending ? (
            <EmergencySkeleton />
          ) : q.error ? (
            <ErrorState onRetry={() => void q.refetch()} />
          ) : (
            <EmergencyNumbers list={q.data} />
          )}
        </div>
      </SheetContent>
    </Sheet>
  )
}

/** Topbar button on every panel (anyone with emergency:read). Icon only on narrow phones. */
export function EmergencyButton() {
  const { t } = useTranslation()
  const { data: me } = useMe()
  const [open, setOpen] = useState(false)
  if (!hasPermission(me, 'emergency:read')) return null
  return (
    <>
      <Button
        variant="outline"
        size="sm"
        className="border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive"
        aria-label={t('emergency.open')}
        onClick={() => setOpen(true)}
      >
        <Siren className="size-4" aria-hidden />
        <span className="hidden sm:inline">{t('emergency.button')}</span>
      </Button>
      <EmergencySheet open={open} onOpenChange={setOpen} />
    </>
  )
}
