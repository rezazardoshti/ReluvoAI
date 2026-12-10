import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    proxy: {
      '/v1/platform': { target: process.env.PLATFORM_API_TARGET ?? 'http://127.0.0.1:3000' },
    },
  },
  preview: { host: '127.0.0.1', port: 6173, strictPort: true },
});
