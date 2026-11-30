export default {
  root: new URL('../../backend', import.meta.url).pathname,
  resolve: { alias: { vitest: new URL('../../frontend/node_modules/vitest/dist/index.js', import.meta.url).pathname } },
  test: { environment: 'node', restoreMocks: true, maxWorkers: 2, include: [
    'src/controllers/__tests__/departmentalTicketClaim.test.js',
    'src/controllers/__tests__/supportTicketDraft.test.js',
    'src/controllers/__tests__/supportTicketConversationAccess.test.js',
    'src/services/__tests__/departmentalSenderReadiness.test.js',
    'src/services/__tests__/workspaceRelayProvisioning.test.js'
  ] }
};
