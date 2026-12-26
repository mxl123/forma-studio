import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { playerBundle } from './src/offline/build.mjs'
export default defineConfig({
  plugins: [react(), playerBundle()],
  resolve: {
    alias: {
      '@edition': fileURLToPath(new URL('./src/edition.ts', import.meta.url)),
    },
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    proxy: { '/api': 'http://127.0.0.1:7821', '/mcp': 'http://127.0.0.1:7821' },
  },
})
