import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { SearchInput } from '@/components/common/search-input'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'

import { guardianQuery, guardianSearchQuery } from '../api'

type Props = {
  /** The chosen guardian id ("" = none yet). */
  value: string
  onChange: (guardianId: string) => void
  invalid?: boolean
}

/**
 * Find a guardian who is already registered (e.g. a sibling's parent) and
 * choose them, so the same person isn't entered twice.
 */
export function GuardianPicker({ value, onChange, invalid }: Props) {
  const { t } = useTranslation()
  const [q, setQ] = useState('')
  const results = useQuery(guardianSearchQuery(q))
  const chosen = useQuery({ ...guardianQuery(value), enabled: !!value })

  if (value) {
    const g = chosen.data
    return (
      <div
        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/40 p-3 text-sm"
        role="status"
      >
        {g ? (
          <div>
            <p className="font-medium">{t('students.admission.chosen', { name: g.full_name, phone: g.phone })}</p>
            {g.students.length > 0 && (
              <p className="text-xs text-muted-foreground">{g.students.map((s) => s.full_name).join(', ')}</p>
            )}
          </div>
        ) : (
          <Skeleton className="h-4 w-48" />
        )}
        <Button type="button" variant="outline" size="sm" onClick={() => onChange('')}>
          {t('students.admission.change')}
        </Button>
      </div>
    )
  }

  return (
    <div className="space-y-2">
      <SearchInput
        value={q}
        onChange={(v) => setQ(v ?? '')}
        label={t('students.admission.searchGuardian')}
        placeholder={t('students.admission.searchGuardianHint')}
      />
      {invalid && <p className="text-sm text-destructive">{t('students.admission.pickGuardian')}</p>}
      {q.trim().length >= 2 && (
        <ul className="divide-y rounded-lg border" aria-label={t('students.admission.searchGuardian')}>
          {results.isPending ? (
            <li className="p-3">
              <Skeleton className="h-4 w-40" />
            </li>
          ) : (results.data ?? []).length === 0 ? (
            <li className="p-3 text-sm text-muted-foreground">{t('students.admission.noGuardianFound')}</li>
          ) : (
            results.data!.map((g) => (
              <li key={g.id} className="flex items-center justify-between gap-2 p-2 text-sm">
                <span>
                  <span className="font-medium">{g.full_name}</span>{' '}
                  <span className="text-muted-foreground">{g.phone}</span>
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => onChange(g.id)}
                  aria-label={`${t('students.admission.choose')}: ${g.full_name}`}
                >
                  {t('students.admission.choose')}
                </Button>
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  )
}
