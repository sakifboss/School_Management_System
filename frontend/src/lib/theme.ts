import { useSyncExternalStore } from 'react'

export type Theme = 'light' | 'dark' | 'system'

const STORAGE_KEY = 'theme' // the inline script in index.html reads the same key
const listeners = new Set<() => void>()
const media = () => window.matchMedia('(prefers-color-scheme: dark)')

function read(): Theme {
  try {
    const v = localStorage.getItem(STORAGE_KEY)
    if (v === 'light' || v === 'dark') return v
  } catch {
    // storage blocked: follow the system
  }
  return 'system'
}

let current: Theme = typeof window === 'undefined' ? 'system' : read()

function resolved(theme: Theme): 'light' | 'dark' {
  if (theme !== 'system') return theme
  return media().matches ? 'dark' : 'light'
}

/** Puts the "dark" class on <html> (Tailwind's dark: variant keys off it). */
function apply() {
  document.documentElement.classList.toggle('dark', resolved(current) === 'dark')
  document.documentElement.style.colorScheme = resolved(current)
}

export function setTheme(theme: Theme) {
  current = theme
  try {
    if (theme === 'system') localStorage.removeItem(STORAGE_KEY)
    else localStorage.setItem(STORAGE_KEY, theme)
  } catch {
    // ignore
  }
  apply()
  listeners.forEach((l) => l())
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  // With "system", follow the OS switching between light and dark.
  const onMedia = () => {
    if (current === 'system') {
      apply()
      listener()
    }
  }
  const mql = media()
  mql.addEventListener('change', onMedia)
  return () => {
    listeners.delete(listener)
    mql.removeEventListener('change', onMedia)
  }
}

/**
 * Light / dark / system theme. A tiny external store read with
 * useSyncExternalStore (like use-mobile.ts), so every component sees the
 * same value without a context provider. The first paint is handled by the
 * inline script in index.html, so there is no flash of the wrong theme.
 */
export function useTheme() {
  const theme = useSyncExternalStore(
    subscribe,
    () => current,
    () => 'system' as Theme,
  )
  return { theme, resolvedTheme: typeof window === 'undefined' ? 'light' : resolved(theme), setTheme }
}
