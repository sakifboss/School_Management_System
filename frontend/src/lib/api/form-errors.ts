import type { FieldValues, Path, UseFormSetError } from 'react-hook-form'

import { fieldErrors, isApiError } from './errors'

type Options = {
  /** Error codes shown as a form-level message, e.g. { invalid_credentials: t(...) }. */
  codes?: Record<string, string>
  /**
   * Error codes whose per-field details get one translated message instead of
   * the server's English text, e.g. { duplicate: t('validation.alreadyUsed') }
   * for 409 {"code": "duplicate", "details": {"name": "is already used"}}.
   */
  fieldCodes?: Record<string, string>
  /** Used when nothing more specific applies. */
  fallback: string
}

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
  { codes = {}, fieldCodes = {}, fallback }: Options,
): boolean {
  const code = isApiError(err) ? err.code : undefined
  const sameMessage = code !== undefined ? fieldCodes[code] : undefined
  let any = false
  for (const [name, message] of Object.entries(fieldErrors(err))) {
    if ((fields as readonly string[]).includes(name)) {
      setError(name as Path<T>, { type: 'server', message: sameMessage ?? message }, { shouldFocus: !any })
      any = true
    }
  }
  if (any) return true
  const mapped = code !== undefined ? codes[code] : undefined
  setError('root.server', { type: 'server', message: mapped ?? fallback })
  return false
}
