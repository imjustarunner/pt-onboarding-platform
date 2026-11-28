export default { root: new URL('.', import.meta.url).pathname, test: {
  environment: 'node', include: ['src/services/__tests__/faxWorkflow.mysql.test.js'], testTimeout: 15000, hookTimeout: 15000
} };
