import { ChevronDown } from 'lucide-react'
import { useId, type ComponentProps, type ReactNode } from 'react'
import type { FieldError as RhfFieldError } from 'react-hook-form'
import { useTranslation } from 'react-i18next'

import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field'
import { cn } from '@/lib/utils'

export type Option = { value: string; label: string }

/** A native <select> styled like the inputs: fully keyboard accessible, works on every phone. */
export function NativeSelect({ className, children, ...props }: ComponentProps<'select'> & { children: ReactNode }) {
  return (
    <div className="relative">
      <select
        className={cn(
          'h-8 w-full min-w-0 appearance-none rounded-lg border border-input bg-transparent py-1 pr-8 pl-2.5 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 md:text-sm dark:bg-input/30 [&>option]:bg-background',
          className,
        )}
        {...props}
      >
        {children}
      </select>
      <ChevronDown
        className="pointer-events-none absolute top-1/2 right-2.5 size-4 -translate-y-1/2 text-muted-foreground"
        aria-hidden
      />
    </div>
  )
}

type Props = {
  label: string
  options: Option[]
  /** First option with an empty value, e.g. "All classes" or "Select…". */
  placeholder?: string
  error?: RhfFieldError | { message?: string }
  hint?: string
} & Omit<ComponentProps<'select'>, 'id' | 'children'>

/** A labelled select (CLAUDE.md rule 8). Works with register() or as a controlled filter. */
export function SelectField({ label, options, placeholder, error, hint, ...rest }: Props) {
  const { t, i18n } = useTranslation()
  const id = useId()
  const describedBy =
    [hint ? `${id}-hint` : '', error?.message ? `${id}-error` : ''].filter(Boolean).join(' ') || undefined
  const message = error?.message && (i18n.exists(error.message) ? String(t(error.message as never)) : error.message)
  return (
    <Field data-invalid={!!error?.message || undefined}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <NativeSelect id={id} aria-invalid={!!error?.message || undefined} aria-describedby={describedBy} {...rest}>
        {placeholder !== undefined && <option value="">{placeholder}</option>}
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </NativeSelect>
      {hint && (
        <FieldDescription id={`${id}-hint`} className="text-xs">
          {hint}
        </FieldDescription>
      )}
      {message && <FieldError id={`${id}-error`}>{message}</FieldError>}
    </Field>
  )
}
