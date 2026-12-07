import combined from './vitest.conversa-packages04-05.config.mjs';

export default {
  ...combined,
  test: {
    ...combined.test,
    include: [
      ...combined.test.include,
      'src/routes/__tests__/enrollmentCompletion.notifyreWebhook.test.js',
      'src/services/__tests__/notifyreDeliveryReconciliation.mysql.test.js',
      'src/services/__tests__/hubMessageQueue.protocol.mysql.test.js',
      'src/services/__tests__/clinicalSmsOutcome.mysql.test.js'
    ]
  }
};
