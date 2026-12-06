import '@testing-library/jest-dom/vitest'

import { cleanup, configure } from '@testing-library/react'
import { afterAll, afterEach, beforeAll } from 'vitest'

import i18n from '@/lib/i18n'

import { server } from './msw'

// jsdom doesn't implement scrolling; the router's scroll restoration calls it.
window.scrollTo = () => {}

// Uploads: jsdom's File / Blob / FormData can't be serialised by Node's fetch
// (the server gets a file named "blob" with the wrong bytes). Use Node's own
// classes, which its fetch understands, so upload tests send real files.
// Node 20 has File and Blob in node:buffer; FormData comes from its fetch.
// (Loaded by a computed name: the app's tsconfig has no Node types, on
// purpose, so browser code can't use process & co.)
const nodeBuffer = (await import(/* @vite-ignore */ `node:${'buffer'}`)) as { Blob: typeof Blob; File: typeof File }
globalThis.Blob = nodeBuffer.Blob
globalThis.File = nodeBuffer.File
globalThis.FormData = (await new Response(new URLSearchParams('a=1')).formData()).constructor as typeof FormData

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
afterAll(async () => {
  server.close()
  // A closing toast (sonner) removes itself 200 ms later with a timer that
  // unmounting doesn't cancel. If a test file ends inside that window the
  // timer fires after jsdom is gone and React throws "window is not defined"
  // as an unhandled error, failing the run. Let pending timers fire first.
  await new Promise((resolve) => setTimeout(resolve, 300))
})
