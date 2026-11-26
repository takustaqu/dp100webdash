import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import pkg from './package.json' with { type: 'json' }

// WebHID requires a secure context: http://localhost counts as one,
// so the plain dev server is enough for local use. GitHub Pages is HTTPS,
// and the relative base keeps the bundle path-agnostic there.
export default defineConfig({
  plugins: [vue()],
  base: './',
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __REPO_URL__: JSON.stringify(pkg.repository.url.replace(/\.git$/, '')),
  },
  server: {
    host: 'localhost',
    port: process.env.PORT ? Number(process.env.PORT) : 5173,
  },
})
