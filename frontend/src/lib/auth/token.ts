/**
 * The access token lives ONLY in this module's memory (CLAUDE.md rule 3):
 * never localStorage / sessionStorage, where any injected script could read
 * it. A page reload forgets it; the httpOnly refresh cookie (which JS can't
 * read at all) gets a new one from POST /auth/refresh.
 */

type Token = { value: string; expiresAt: number }

let token: Token | null = null

export function getAccessToken(): string | null {
  return token?.value ?? null
}

export function setAccessToken(t: { access_token: string; expires_at: string }) {
  token = { value: t.access_token, expiresAt: Date.parse(t.expires_at) }
}

export function clearAccessToken() {
  token = null
}

/** For tests. */
export function accessTokenExpiresAt(): number | null {
  return token?.expiresAt ?? null
}
