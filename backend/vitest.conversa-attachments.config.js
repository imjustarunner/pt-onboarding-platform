export default {
  root: new URL('.', import.meta.url).pathname,
  resolve: { alias: { vitest: new URL('../frontend/node_modules/vitest/dist/index.js', import.meta.url).pathname } },
  test: { environment: 'node', restoreMocks: true, include: [
    'src/services/__tests__/chatAttachmentPolicy.test.js',
    'src/services/__tests__/publicChatAttachmentGuard.test.js',
    'src/services/__tests__/privateChatAttachment.test.js',
    'src/services/__tests__/chatAttachmentBoundary.test.js',
    'src/services/__tests__/legacyChatAttachmentRegistryMigration.test.js',
    'src/services/__tests__/legacyChatAttachmentRegistry.mysql.test.js',
    'src/services/__tests__/conversaRegistryGuard.mysql.test.js',
    'src/services/__tests__/conversaAttachmentMaintenance.test.js',
    'src/services/__tests__/conversaBootstrap.mysql.test.js',
    'src/services/__tests__/messaging.secureAttachmentAccess.test.js'
  ] }
};
