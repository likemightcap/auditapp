import { viewerDocument } from './scripts/viewerDocument.ts'
import { devCache } from './scripts/devCache.ts'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  base: './',
  plugins: [react(), viewerDocument(), devCache()],
})
