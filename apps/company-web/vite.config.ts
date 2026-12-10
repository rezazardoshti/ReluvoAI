import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: 5174,
    strictPort: true,
    proxy: {
      '/v1/company': { target: process.env.COMPANY_API_TARGET ?? 'http://127.0.0.1:3000' },
      '/v1/billing': { target: process.env.COMPANY_API_TARGET ?? 'http://127.0.0.1:3000' },
    },
  },
  preview: { host: '127.0.0.1', port: 6174, strictPort: true },
});
