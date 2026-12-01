import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Bản build chạy cùng cổng với bản dev để backend (CORS_ORIGINS) nhận luôn
  preview: { port: 5173, strictPort: true },
})
