import { defineConfig } from 'vitest/config';
export default defineConfig({
  root: new URL('.', import.meta.url).pathname,
  test: { environment: 'node', fileParallelism: false, testTimeout: 15000, hookTimeout: 30000,
    include: ['src/services/__tests__/clinicalDraftRecovery.test.js',
      'src/controllers/__tests__/clinicalDraftRecovery.controller.test.js',
      'src/middleware/__tests__/clinicalDraftRecoveryLogging.test.js'] }
});
