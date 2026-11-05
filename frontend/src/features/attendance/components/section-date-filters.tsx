import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useId } from 'react'
import { useTranslation } from 'react-i18next'

import { SelectField } from '@/components/common/select-field'
import { Button } from '@/components/ui/button'
import { Field, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import type { SectionChoice } from '@/features/staff/my-sections'

import { shiftDate } from '../months'

/** The section picker used by the register and the monthly report. */
export function SectionField({
  choices,
  value,
  onChange,
}: {
  choices: readonly SectionChoice[]
  value: string | undefined
  onChange: (sectionId: string) => void
}) {
  const { t } = useTranslation()
  return (
    <SelectField
      label={t('attendance.filters.section')}
      value={value ?? ''}
      options={choices.map((c) => ({ value: c.sectionId, label: c.label }))}
      onChange={(e) => onChange(e.target.value)}
    />
  )
}

/** A date input with previous / next day buttons; never past `max` (today). */
export function DateField({ value, max, onChange }: { value: string; max: string; onChange: (date: string) => void }) {
  const { t } = useTranslation()
  const id = useId()
  return (
    <Field>
      <FieldLabel htmlFor={id}>{t('attendance.filters.date')}</FieldLabel>
      <div className="flex gap-1">
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label={t('attendance.filters.previousDay')}
          onClick={() => onChange(shiftDate(value, -1))}
        >
          <ChevronLeft className="size-4" aria-hidden />
        </Button>
        <Input
          id={id}
          type="date"
          value={value}
          max={max}
          required
          // An emptied or future date is ignored; the URL keeps a valid day.
          onChange={(e) => e.target.value && e.target.value <= max && onChange(e.target.value)}
        />
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label={t('attendance.filters.nextDay')}
          disabled={value >= max}
          onClick={() => onChange(shiftDate(value, 1))}
        >
          <ChevronRight className="size-4" aria-hidden />
        </Button>
      </div>
    </Field>
  )
}
