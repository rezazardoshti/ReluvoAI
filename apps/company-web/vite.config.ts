import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      output: {
        assetFileNames: ({ names }) =>
          names.some((name) => name.endsWith('.mjs'))
            ? 'assets/[name]-[hash].js'
            : 'assets/[name]-[hash][extname]',
      },
      input: {
        main: fileURLToPath(new URL('./index.html', import.meta.url)),
        attachment: fileURLToPath(new URL('./attachment-viewer.html', import.meta.url)),
      },
    },
  },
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
