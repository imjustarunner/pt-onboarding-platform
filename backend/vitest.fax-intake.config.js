export default {
  root: new URL('.', import.meta.url).pathname,
  test: { environment: 'node', include: ['src/services/__tests__/fax*.test.js', 'src/routes/__tests__/enrollmentCompletion.notifyreWebhook.test.js'], exclude: ['**/*.mysql.test.js'], restoreMocks: true }
};
