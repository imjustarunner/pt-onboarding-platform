export default {
  root: new URL('.', import.meta.url).pathname,
  resolve: { alias: { vitest: new URL('../frontend/node_modules/vitest/dist/index.js', import.meta.url).pathname } },
  test: {
    environment: 'node',
    include: [
      'src/services/__tests__/communicationResourcePrincipal.test.js',
      'src/services/__tests__/communicationResourceAccess.test.js',
      'src/services/__tests__/chatResourceAccess.test.js',
      'src/services/__tests__/messaging.access.test.js',
      'src/services/__tests__/privateMailboxAccess.test.js',
      'src/services/__tests__/messaging.qv.test.js',
      'src/services/__tests__/messaging.quickViewSecureBoundary.test.js',
      'src/services/mobile/__tests__/agencyScope.test.js',
      'src/services/mobile/__tests__/conversa.routes.test.js',
      'src/utils/__tests__/agencyAccessContext.test.js',
      'src/utils/__tests__/agencyAccessPolicy.test.js',
      'src/middleware/__tests__/agencyAccessProfiles.test.js',
      'src/controllers/__tests__/chatPulse.unsend.test.js'
    ],
    restoreMocks: true
  }
};
