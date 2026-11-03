import '@testing-library/jest-dom/vitest'

import { cleanup, configure } from '@testing-library/react'
import { afterAll, afterEach, beforeAll } from 'vitest'

import i18n from '@/lib/i18n'

import { server } from './msw'

// jsdom doesn't implement scrolling; the router's scroll restoration calls it.
window.scrollTo = () => {}

// jsdom has no ResizeObserver; Radix uses it to position tooltips and
// popovers (e.g. hovering a sidebar link). Browsers all have it.
if (typeof window.ResizeObserver === 'undefined') {
  window.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver
}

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

// Route-level tests load code-split pages on first use; give findBy* /
// waitFor up to 5 s instead of 1 s so a cold import isn't a false failure.
configure({ asyncUtilTimeout: 5000 })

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
