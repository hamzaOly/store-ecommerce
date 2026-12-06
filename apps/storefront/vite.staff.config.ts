import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const api = {
  '/api': {
    target: process.env.STORE_API_TARGET ?? 'http://app:3000',
    changeOrigin: false,
    rewrite: (path: string) => path.replace(/^\/api/, ''),
  },
};

export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    sourcemap: false,
    outDir: 'dist-staff',
    rollupOptions: { input: 'staff.html' },
  },
  server: { proxy: api },
  preview: { proxy: api },
});
