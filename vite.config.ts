import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'
import { fileURLToPath } from 'node:url'

export default defineConfig({
  base: './',
  // onnxruntime-web build that loads its .wasm at runtime from env.wasm.wasmPaths (jsDelivr) instead of bundling a 24 MB file
  resolve: { alias: { 'onnxruntime-web': fileURLToPath(new URL('./node_modules/onnxruntime-web/dist/ort.min.mjs', import.meta.url)) } },
  plugins: [react(), tailwindcss()],
  build: {
    chunkSizeWarningLimit: 4000,
    rollupOptions: {
      output: {
        // A few stable chunks: AI runtime and PDF libs load lazily, pages are grouped.
        manualChunks(id: string) {
          if (id.includes('@tensorflow')) return 'ai-tf'
          if (id.includes('onnxruntime-web')) return 'ai-ort'
          if (/jspdf|html2canvas|dompurify|canvg|fflate/.test(id)) return 'pdf'
          if (id.includes('node_modules')) return 'vendor'
          if (id.includes('/src/pages/')) return 'pages'
          return undefined
        },
      },
    },
  },
})
