export default {
  root: new URL('.', import.meta.url).pathname,
  resolve: { alias: { vitest: new URL('../frontend/node_modules/vitest/dist/index.js', import.meta.url).pathname } },
  test: { environment: 'node', maxWorkers: 1, include: ['src/services/__tests__/staffVerbalReminderConsent.mysql.test.js'] }
};
