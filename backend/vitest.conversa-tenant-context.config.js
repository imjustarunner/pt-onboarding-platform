export default {
  root: new URL('.', import.meta.url).pathname,
  resolve: { alias: { vitest: new URL('../frontend/node_modules/vitest/dist/index.js', import.meta.url).pathname } },
  test: { environment: 'node', restoreMocks: true, include: ['src/services/__tests__/appointmentConversaSms.test.js', 'src/services/__tests__/appointmentConversaQueue.test.js', 'src/services/__tests__/messagesHub.tenantContext.test.js', 'src/services/__tests__/chatDirectOrganization.test.js'] }
};
