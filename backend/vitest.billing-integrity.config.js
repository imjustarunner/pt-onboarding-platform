export default {
  root: new URL('.', import.meta.url).pathname,
  resolve: { alias: { vitest: new URL('../frontend/node_modules/vitest/dist/index.js', import.meta.url).pathname } },
  test: {
    environment: 'node',
    include: ['src/services/__tests__/h0004ClaimTrace.test.js','src/services/__tests__/h0004PatientBilling.test.js','src/services/__tests__/sessionClaimWindow.test.js','src/services/__tests__/signedH0004Claim.test.js'],
    restoreMocks: true
  }
};
