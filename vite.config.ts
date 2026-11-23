import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { proxy: { '/api': 'http://127.0.0.1:8787', '/webhook': 'http://127.0.0.1:8787' } },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'server/**/*.test.ts'],
    globalSetup: ['server/test/global-setup.ts'],
    fileParallelism: false,
    env: {
      DATABASE_URL: 'file:./server/data/test.db',
      DOCTOR_PHONES: '9000000001,9000000002',
      WHATSAPP_APP_SECRET: 'test-secret',
      WHATSAPP_VERIFY_TOKEN: 'test-verify',
      APP_ORIGIN: 'http://127.0.0.1:5173',
    },
  },
});
