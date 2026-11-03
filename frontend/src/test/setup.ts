import '@testing-library/jest-dom/vitest'

import { cleanup } from '@testing-library/react'
import { afterAll, afterEach, beforeAll } from 'vitest'

import i18n from '@/lib/i18n'

import { server } from './msw'

// jsdom has no matchMedia; the theme store and the sidebar's useIsMobile use it.
if (!window.matchMedia) {
  window.matchMedia = (query: string) =>
    ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    }) as MediaQueryList
}

// Tests assert English text; set it explicitly instead of relying on storage.
void i18n.changeLanguage('en')

// MSW answers API calls in tests (never in production code). Any request
// without a handler fails the test, so nothing reaches a real server.
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => {
  server.resetHandlers()
  cleanup()
})
afterAll(() => server.close())
