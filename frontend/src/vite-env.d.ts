/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Optional API origin; defaults to the page's own origin (dev proxy). */
  readonly VITE_API_BASE_URL?: string
  /** "true" shows the router + query devtools in `npm run dev` (off by default). */
  readonly VITE_DEVTOOLS?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
