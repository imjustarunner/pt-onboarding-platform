export default {
  root: new URL('.', import.meta.url).pathname,
  resolve: { alias: { vitest: new URL('../frontend/node_modules/vitest/dist/index.js', import.meta.url).pathname } },
  test: {
    environment: 'node', env: { SKIP_DB_CONNECT: '1' }, fileParallelism: false,
    include: [
      'src/services/__tests__/conversationTicketAssociation.test.js',
      'src/services/__tests__/unifiedInbox.ticketAssociation.test.js',
      'src/services/__tests__/conversaEmailWork.mysql.test.js',
      'src/services/__tests__/messaging.conversationModel.test.js',
      'src/services/__tests__/supportTicketRead.test.js',
      'src/services/__tests__/familyNotificationReplyRelease.mysql.test.js',
      'src/services/__tests__/cancellationReceiptConfirmation.test.js',
      'src/services/__tests__/cancellationEmailReceipt.confirmation.test.js',
      'src/services/__tests__/familyNotificationReplyRouting.test.js',
      'src/services/__tests__/familyNotificationReplyReleaseRegression.test.js'
    ],
    restoreMocks: true
  }
};
