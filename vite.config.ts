import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath } from 'node:url';
import { TEST_DATABASE_URL, loadDotEnv } from './server/dbDefaults.ts';

loadDotEnv(); // so TEST_DATABASE_URL from .env reaches the test setup and every worker

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@rem/core': fileURLToPath(new URL('./packages/core/src/index.ts', import.meta.url)) } },
  server: { proxy: { '/api': process.env.REM_API_URL ?? 'http://127.0.0.1:8787', '/webhook': process.env.REM_API_URL ?? 'http://127.0.0.1:8787', '/admin-api': process.env.REM_API_URL ?? 'http://127.0.0.1:8787' } },
  // Two entries: the doctor app (index.html) and the super admin console (admin/index.html, served on the admin host).
  build: { rollupOptions: { input: { main: fileURLToPath(new URL('./index.html', import.meta.url)), admin: fileURLToPath(new URL('./admin/index.html', import.meta.url)) } } },
  test: {
    environment: 'node',
    testTimeout: 30_000,
    hookTimeout: 60_000,
    include: ['src/**/*.test.{ts,tsx}', 'packages/**/*.test.ts', 'server/**/*.test.ts'],
    globalSetup: ['server/test/global-setup.ts'],
    fileParallelism: false,
    env: {
      DATABASE_URL: process.env.TEST_DATABASE_URL ?? TEST_DATABASE_URL,
      BOOTSTRAP_OWNER_PHONE: '9000000009',
      WHATSAPP_APP_SECRET: 'test-secret',
      WHATSAPP_VERIFY_TOKEN: 'test-verify',
      PILOT_LANGUAGES: 'en,hi,te,ta,kn',
      // Tests never reach WhatsApp, whatever .env says: without a token and number id the client stays in mock mode.
      WHATSAPP_TOKEN: '',
      WHATSAPP_PHONE_NUMBER_ID: '',
      WHATSAPP_DISPLAY_NUMBER: '',
      PRIVACY_URL: '',
      // Tests never reach Wispr Flow, whatever .env says: they inject a fake provider (server/stt).
      STT_PROVIDER: 'browser',
      WISPR_API_KEY: '',
      // Nor any language model: a developer's key in .env must never be used by a test.
      LLM_PROVIDER: 'none',
      LLM_API_KEY: '',
      LLM_BASE_URL: '',
      OUTBOX_SPACING_MS: '0',
      // No undo window in tests by default (a plan is releasable at once); the undo tests set the real 10 s themselves.
      UNDO_HOLD_MS: '0',
      APP_ORIGIN: 'http://127.0.0.1:5173',
      // A developer's local .env (dev routes, dev admin login) must never change test results.
      NODE_ENV: 'test',
      ENABLE_DEV_ROUTES: 'false',
      VAPID_PUBLIC_KEY: 'test-vapid-public',
      VAPID_PRIVATE_KEY: 'test-vapid-private',
    },
  },
});
