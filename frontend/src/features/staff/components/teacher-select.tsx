import { useTranslation } from 'react-i18next'

import { NativeSelect } from '@/components/common/select-field'
import { cn } from '@/lib/utils'

import type { Staff } from '../api'

type Props = {
  /** Accessible name, e.g. "Mathematics teacher, Class 6 · A". */
  label: string
  teachers: readonly Staff[]
  /** Staff id, or "" for nobody. */
  value: string
  onChange: (staffId: string) => void
  /**
   * The saved person, shown even when they can no longer be picked (e.g.
   * on leave or resigned) so the cell never looks empty by mistake.
   */
  saved?: { id: string; name: string }
  edited?: boolean
  error?: string
  disabled?: boolean
  className?: string
}

/** A native select of teachers with a "Not assigned" choice; keyboard and phone friendly. */
export function TeacherSelect({ label, teachers, value, onChange, saved, edited, error, disabled, className }: Props) {
  const { t } = useTranslation()
  const missing = saved && saved.id && !teachers.some((s) => s.id === saved.id)
  return (
    <div className={cn('space-y-1', className)}>
      <NativeSelect
        aria-label={label}
        value={value}
        disabled={disabled}
        aria-invalid={!!error || undefined}
        title={error}
        onChange={(e) => onChange(e.target.value)}
        className={cn(edited && 'border-amber-500 bg-amber-50 dark:bg-amber-500/10', !value && 'text-muted-foreground')}
      >
        <option value="">{t('staff.assignments.notAssigned')}</option>
        {missing && <option value={saved.id}>{t('staff.assignments.cannotTeachNow', { name: saved.name })}</option>}
        {teachers.map((s) => (
          <option key={s.id} value={s.id}>
            {s.full_name} ({s.employee_code})
          </option>
        ))}
      </NativeSelect>
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  )
}
