import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss()],
  build: {
    chunkSizeWarningLimit: 4000,
    rollupOptions: {
      output: {
        // A few stable chunks: AI runtime and PDF libs load lazily, pages are grouped.
        manualChunks(id: string) {
          if (id.includes('@tensorflow')) return 'ai-tf'
          if (/jspdf|html2canvas|dompurify|canvg|fflate/.test(id)) return 'pdf'
          if (id.includes('node_modules')) return 'vendor'
          if (id.includes('/src/pages/')) return 'pages'
          return undefined
        },
      },
    },
  },
})
