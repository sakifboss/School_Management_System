import { useQuery } from '@tanstack/react-query'
import { Siren } from 'lucide-react'
import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { ErrorState } from '@/components/common/error-state'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { useMe } from '@/features/auth/api'
import { hasPermission } from '@/lib/auth/permissions'

import { emergencyQuery } from '../api'
import { EmergencyNumbers, EmergencySkeleton } from './emergency-bits'
import { EmergencySheet } from './emergency-button'

/** How many of the school's numbers the card shows before "See all". */
const CARD_SCHOOL_NUMBERS = 3

/** Dashboard card on every panel: the national numbers and the first school numbers. */
export function EmergencyCard() {
  const { t } = useTranslation()
  const { data: me } = useMe()
  const allowed = hasPermission(me, 'emergency:read')
  const q = useQuery({ ...emergencyQuery, enabled: allowed })
  const [open, setOpen] = useState(false)
  const titleId = useId()
  if (!allowed) return null
  const more = (q.data?.school.length ?? 0) > CARD_SCHOOL_NUMBERS
  return (
    <Card role="region" aria-labelledby={titleId}>
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <CardTitle id={titleId} className="flex items-center gap-2 text-base">
          <Siren className="size-4 text-destructive" aria-hidden />
          {t('emergency.title')}
        </CardTitle>
        {more && (
          <Button variant="ghost" size="sm" onClick={() => setOpen(true)}>
            {t('emergency.seeAll')}
          </Button>
        )}
      </CardHeader>
      <CardContent>
        {q.isPending ? (
          <EmergencySkeleton />
        ) : q.error ? (
          <ErrorState onRetry={() => void q.refetch()} />
        ) : (
          <EmergencyNumbers list={q.data} schoolLimit={CARD_SCHOOL_NUMBERS} />
        )}
      </CardContent>
      <EmergencySheet open={open} onOpenChange={setOpen} />
    </Card>
  )
}
