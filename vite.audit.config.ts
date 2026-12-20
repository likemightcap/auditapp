import { viewerDocument } from './scripts/viewerDocument.ts'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  base: './',
  plugins: [react(), viewerDocument()],
  publicDir: false,
  build: {
    // A separate build preserves the map bundle instead of extracting shared chunks.
    emptyOutDir: false,
    assetsDir: 'audit-assets',
    rolldownOptions: {
      input: fileURLToPath(new URL('./audit.html', import.meta.url)),
    },
  },
})
