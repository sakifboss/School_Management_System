/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Optional API origin; defaults to the page's own origin (dev proxy). */
  readonly VITE_API_BASE_URL?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
