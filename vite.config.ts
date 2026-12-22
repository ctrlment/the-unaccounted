import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { resolve } from 'node:path'

export default defineConfig({
  root: 'client',
  base: './',
  plugins: [react()],
  build: { outDir: resolve(import.meta.dirname, 'dist/public'), emptyOutDir: true, chunkSizeWarningLimit: 1200 },
  server: { host: true, proxy: { '/socket.io': { target: 'http://localhost:3000', ws: true } } }
})
