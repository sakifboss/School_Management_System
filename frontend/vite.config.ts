/// <reference types="vitest/config" />
import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import { tanstackRouter } from '@tanstack/router-plugin/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

import pkg from './package.json' with { type: 'json' }

// The API runs on :8080. Proxying /api through the dev server keeps the
// browser on one origin, so the httpOnly refresh cookie (path /api/v1/auth)
// is sent without any CORS setup (CLAUDE.md rule 9).
const apiTarget = process.env.VITE_API_PROXY ?? 'http://localhost:8080'

export default defineConfig({
  plugins: [
    // Must come before react(): it generates src/routeTree.gen.ts from
    // src/routes/ and splits each route into its own chunk. Not under Vitest:
    // tests should load every page up front, not time lazy imports.
    tanstackRouter({ target: 'react', autoCodeSplitting: !process.env.VITEST }),
    react(),
    tailwindcss(),
  ],
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          // React, react-dom and scheduler always share one chunk. Left to
          // itself rolldown sometimes put a copy of React in two chunks
          // (with the Parents panel routes); hooks from one copy then ran
          // under the other's renderer and every page crashed
          // ("Cannot read properties of null (reading 'useRef')").
          groups: [
            {
              name: 'react',
              test: /[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/,
              priority: 20,
            },
          ],
        },
      },
    },
  },
  resolve: {
    alias: { '@': path.resolve(import.meta.dirname, './src') },
  },
  server: {
    // 15173, not Vite's 5173: Windows often reserves 5141-5240 (Hyper-V),
    // the same reason Postgres, Redis and Chrome use 15433/16379/19222.
    port: 15173,
    strictPort: true,
    proxy: {
      '/api': { target: apiTarget, changeOrigin: true },
    },
  },
  test: {
    // Tests import describe/it/expect from "vitest" explicitly (no globals).
    globals: false,
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
    css: false,
    // Route-level flows (multi-step forms typed with userEvent) need more than
    // the 5 s default when every test file runs in parallel.
    testTimeout: 15_000,
  },
})
