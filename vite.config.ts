import { defineConfig } from 'vite'
import { fileURLToPath, URL } from 'node:url'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig(({mode})=>({
  base: './',
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  build: {
    outDir: mode==='offline'?'tmp/standalone':'dist',
    target: 'es2022',
    assetsInlineLimit: 110000,
    modulePreload: mode==='offline'?false:{polyfill:false},
    cssCodeSplit: false,
    chunkSizeWarningLimit: 4000,
    rollupOptions: {output: {inlineDynamicImports: mode==='offline'}},
  },
}))
