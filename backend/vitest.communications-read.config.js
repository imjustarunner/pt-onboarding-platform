export default {
  root: new URL('.', import.meta.url).pathname,
  cacheDir: process.env.PT_RELEASE_TEST_CACHE || new URL('./node_modules/.vite/communications-read',import.meta.url).pathname,
  resolve: { alias: { vitest: new URL('../frontend/node_modules/vitest/dist/index.js', import.meta.url).pathname } },
  test: { environment:'node', include:['src/services/__tests__/communicationsRead*.test.js'], fileParallelism:false, testTimeout:120000, hookTimeout:120000, restoreMocks:true }
};
