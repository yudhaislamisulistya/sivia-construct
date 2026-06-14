import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    host: true,          // listen on 0.0.0.0 (reachable from outside the container)
    port: 5173,
    strictPort: true,
    // Accept requests regardless of the Host header so the dev server works
    // when reached via the container IP / a mapped host port (Vite blocks
    // unknown hosts by default; this can't be set via a CLI flag).
    allowedHosts: true,
  },
})
