export default {
  root: new URL('.', import.meta.url).pathname,
  resolve: { alias: { vitest: new URL('../frontend/node_modules/vitest/dist/index.js', import.meta.url).pathname } },
  test: { environment: 'node', restoreMocks: true, execArgv: ['--experimental-sqlite'], include: [
    'src/models/__tests__/ReferralPacketDraft.visibility.test.js',
    'src/controllers/__tests__/referralDraftRecovery.test.js',
    'src/controllers/__tests__/unassignedDocuments.summary.test.js',
    'src/services/__tests__/referralDraftRecovery.test.js'
  ] }
};
