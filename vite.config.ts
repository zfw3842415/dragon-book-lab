import { defineConfig } from 'vite'
import { fileURLToPath, URL } from 'node:url'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { interactiveCover } from './scripts/cover'

export default defineConfig(({mode})=>({
  base: './',
  plugins: [react(), tailwindcss(), interactiveCover()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  build: {
    outDir: mode==='offline'?'tmp/standalone':'dist',
    target: 'es2022',
    assetsInlineLimit: 110000,
    modulePreload: mode==='offline'?false:{polyfill:false},
    cssCodeSplit: false,
    chunkSizeWarningLimit: 4000,
    rollupOptions: {
      output: mode==='offline'?{inlineDynamicImports:true}:{
        manualChunks(id:string){
          if(id.includes('pdfjs-dist')||id.includes('.css')||id.includes('.woff'))return
          if(id.includes('/node_modules/'))return 'dependencies'
          const note=id.match(/\/src\/course\/(?:notes|inquiries)\/([^/]+)\.json/)
          if(note)return /^(?:[1-6]|meta-front|meta-middle)$/.test(note[1])?'foundations':'advanced'
          if(/\/src\/(?:lab|course|compiler)\//.test(id))return 'models'
          if(id.includes('/src/visuals/')&&!id.endsWith('/Stage.tsx'))return 'graphics'
        }
      }
    },
  },
}))
