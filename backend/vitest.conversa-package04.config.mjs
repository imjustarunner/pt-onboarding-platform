export default {
  root: new URL('.', import.meta.url).pathname,
  resolve: { alias: { vitest: new URL('../frontend/node_modules/vitest/dist/index.js', import.meta.url).pathname } },
  test: { environment: 'node', env: { SKIP_DB_CONNECT: '1' }, fileParallelism: false,
    include: ['src/services/__tests__/emailWork.test.js', 'src/services/__tests__/emailIntakeWork.test.js',
      'src/services/__tests__/emailCanonicalIntakeWork.test.js', 'src/services/__tests__/emailWorkCompletion.test.js'], restoreMocks: true }
};
