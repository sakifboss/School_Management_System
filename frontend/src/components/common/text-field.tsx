import { Eye, EyeOff } from 'lucide-react'
import { useId, useState, type ComponentProps } from 'react'
import type { FieldError as RhfFieldError, UseFormRegisterReturn } from 'react-hook-form'
import { useTranslation } from 'react-i18next'

import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'

type Props = {
  label: string
  /** register('field') from React Hook Form. */
  registration: UseFormRegisterReturn
  error?: RhfFieldError
  /** Values for placeholders in a translated error, e.g. { min: 1, max: 500 }. */
  errorValues?: Record<string, string | number>
  /** Help text under the input (linked with aria-describedby). */
  hint?: string
} & Omit<ComponentProps<'input'>, 'id' | 'name' | 'onChange' | 'onBlur' | 'ref'>

/**
 * A labelled input wired to React Hook Form (CLAUDE.md rules 6 and 8): the
 * label is linked to the input, the error is announced (role="alert") and
 * tied to the input with aria-describedby. Error messages may be i18n keys
 * (from the Zod schemas) or plain text (from the API); keys are translated.
 * type="password" gets a show/hide button.
 */
export function TextField({ label, registration, error, errorValues, hint, type = 'text', ...rest }: Props) {
  const { t, i18n } = useTranslation()
  const id = useId()
  const errorId = `${id}-error`
  const hintId = `${id}-hint`
  const [show, setShow] = useState(false)
  const isPassword = type === 'password'
  const message =
    error?.message &&
    // The key comes from a Zod schema at runtime, so the typed t() overloads
    // can't check it; String() gives a plain string either way.
    (i18n.exists(error.message) ? String(t(error.message as never, errorValues as never)) : error.message)
  const describedBy = [hint ? hintId : '', error ? errorId : ''].filter(Boolean).join(' ') || undefined

  return (
    <Field data-invalid={!!error || undefined}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <div className="relative">
        <Input
          id={id}
          type={isPassword && show ? 'text' : type}
          aria-invalid={!!error || undefined}
          aria-describedby={describedBy}
          className={isPassword ? 'pr-10' : undefined}
          {...rest}
          {...registration}
        />
        {isPassword && (
          <button
            type="button"
            className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-muted-foreground hover:text-foreground"
            aria-label={show ? t('auth.hidePassword') : t('auth.showPassword')}
            aria-pressed={show}
            onClick={() => setShow((s) => !s)}
          >
            {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
          </button>
        )}
      </div>
      {hint && (
        <FieldDescription id={hintId} className="text-xs">
          {hint}
        </FieldDescription>
      )}
      {message && <FieldError id={errorId}>{message}</FieldError>}
    </Field>
  )
}
