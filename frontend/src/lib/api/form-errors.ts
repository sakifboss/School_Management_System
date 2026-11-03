import type { FieldValues, Path, UseFormSetError } from 'react-hook-form'

import { fieldErrors, isApiError } from './errors'

/**
 * Puts a failed request's errors on the form (CLAUDE.md rule 6):
 *  - error.details {"email": "..."} -> that field's error;
 *  - known error codes -> the message you map them to (shown on the form);
 *  - anything else -> `fallback` on the form.
 * Returns true when at least one field error was set.
 */
export function applyApiErrors<T extends FieldValues>(
  err: unknown,
  setError: UseFormSetError<T>,
  fields: readonly Path<T>[],
  { codes = {}, fallback }: { codes?: Record<string, string>; fallback: string },
): boolean {
  let any = false
  for (const [name, message] of Object.entries(fieldErrors(err))) {
    if ((fields as readonly string[]).includes(name)) {
      setError(name as Path<T>, { type: 'server', message })
      any = true
    }
  }
  if (any) return true
  const mapped = isApiError(err) ? codes[err.code] : undefined
  setError('root.server', { type: 'server', message: mapped ?? fallback })
  return false
}
