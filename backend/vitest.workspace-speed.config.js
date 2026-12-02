export default {
  root: new URL('.', import.meta.url).pathname,
  cacheDir: process.env.PT_RELEASE_TEST_CACHE || new URL('./node_modules/.vite/workspace-speed', import.meta.url).pathname,
  resolve: { alias: { vitest: new URL('../frontend/node_modules/vitest/dist/index.js', import.meta.url).pathname } },
  test: { environment: 'node', fileParallelism: false, restoreMocks: true, include: [
    'src/services/__tests__/communicationQualityCountCache.test.js',
    'src/services/__tests__/communicationBadgeQuality.test.js',
    'src/services/__tests__/schoolEventStaffingRead.test.js',
    'src/controllers/__tests__/communicationsNavigation.test.js',
    'src/controllers/__tests__/unassignedDocuments.summary.test.js',
    'src/controllers/__tests__/unifiedInboxNavigation.test.js'
  ] }
};
