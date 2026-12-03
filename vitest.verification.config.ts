import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

// Server-flow tests substitute every backend, provider and notification dependency.
export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  test: {
    environment: 'node',
    include: ['src/lib/didit-writeback.test.ts', 'src/lib/didit-delivered-decision.test.ts', 'src/lib/didit-webhook-recovery.test.ts', 'src/lib/didit-session-sync.test.ts', 'src/lib/fund-verification-link-model.test.ts'],
  },
});