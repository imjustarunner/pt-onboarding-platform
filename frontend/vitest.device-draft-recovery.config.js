import { defineConfig } from 'vitest/config';
export default defineConfig({
  root: new URL('.', import.meta.url).pathname,
  test: { environment: 'node', fileParallelism: false, testTimeout: 15000, hookTimeout: 30000,
    include: ['src/utils/__tests__/clinicalDraftRecovery.test.js'] }
});
