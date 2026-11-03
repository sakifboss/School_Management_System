import type { components } from './schema'

type ErrorBody = components['schemas']['Error']

/**
 * Every failed API call becomes an ApiError, so components and queries deal
 * with one shape: the backend's {"error": {code, message, details}} envelope
 * (CLAUDE.md backend rule 8), plus status 0 for "could not reach the server".
 */
export class ApiError extends Error {
  readonly status: number
  readonly code: string
  readonly details: Record<string, unknown>

  constructor(status: number, code: string, message: string, details: Record<string, unknown> = {}) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.details = details
  }

  /** 4xx: the request itself is wrong (validation, 403, 404). Retrying won't help. */
  get isClientError() {
    return this.status >= 400 && this.status < 500
  }

  get isNetworkError() {
    return this.status === 0
  }
}

export function isApiError(err: unknown): err is ApiError {
  return err instanceof ApiError
}

function isErrorBody(body: unknown): body is ErrorBody {
  if (typeof body !== 'object' || body === null || !('error' in body)) return false
  const e = (body as { error: unknown }).error
  return typeof e === 'object' && e !== null && 'code' in e && 'message' in e
}

/** Builds an ApiError from an openapi-fetch error body and its response. */
export function toApiError(body: unknown, response: Response): ApiError {
  if (isErrorBody(body)) {
    return new ApiError(response.status, body.error.code, body.error.message, body.error.details ?? {})
  }
  return new ApiError(response.status, `http_${response.status}`, response.statusText || 'request failed')
}

type FetchResult<T> = { data?: T; error?: unknown; response: Response }

/**
 * Turns an openapi-fetch result into its data or a thrown ApiError. Use it in
 * queryFn / mutationFn so TanStack Query sees failures as errors:
 *
 *   queryFn: async () => unwrap(await api.GET('/api/v1/me'))
 */
export function unwrap<T>(result: FetchResult<T>): T {
  if (result.error !== undefined || !result.response.ok) {
    throw toApiError(result.error, result.response)
  }
  return result.data as T
}

/**
 * Field errors for a form: the backend puts per-field messages in
 * error.details (e.g. {"email": "must be a valid email"}); nested paths like
 * "guardians.0.phone" are kept as dotted keys, which React Hook Form's
 * setError understands. Non-string details are ignored.
 */
export function fieldErrors(err: unknown): Record<string, string> {
  if (!isApiError(err)) return {}
  const out: Record<string, string> = {}
  const walk = (value: unknown, prefix: string) => {
    if (typeof value === 'string') {
      if (prefix) out[prefix] = value
    } else if (typeof value === 'object' && value !== null) {
      for (const [k, v] of Object.entries(value)) {
        // The API writes list items as "guardians[0].phone"; React Hook Form
        // names that field "guardians.0.phone".
        const key = k.replace(/\[(\d+)\]/g, '.$1')
        walk(v, prefix ? `${prefix}.${key}` : key)
      }
    }
  }
  walk(err.details, '')
  return out
}
