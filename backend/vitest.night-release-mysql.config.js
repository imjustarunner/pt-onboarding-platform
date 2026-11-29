export default {
  root: new URL('.', import.meta.url).pathname,
  resolve: { alias: { vitest: new URL('../frontend/node_modules/vitest/dist/index.js', import.meta.url).pathname } },
  test: {
    environment: 'node',
    include: [
      'src/services/__tests__/billingWorkItems.mysql.test.js',
      'src/services/__tests__/treatmentPlanApproval.mysql.test.js'
    ],
    maxWorkers: 1,
    hookTimeout: 15000,
    testTimeout: 20000
  }
};
