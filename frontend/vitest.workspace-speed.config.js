export default {
  root: new URL('.', import.meta.url).pathname,
  cacheDir: process.env.PT_RELEASE_TEST_CACHE || new URL('./node_modules/.vite/workspace-speed', import.meta.url).pathname,
  test: { environment: 'jsdom', fileParallelism: false, restoreMocks: true, include: [
    'src/store/__tests__/communicationsCounts.test.js',
    'src/services/__tests__/startupRequests.test.js'
  ] }
};
