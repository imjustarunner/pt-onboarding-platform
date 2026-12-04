export default {
  root: new URL('.', import.meta.url).pathname,
  resolve: { alias: { vitest: new URL('../frontend/node_modules/vitest/dist/index.js', import.meta.url).pathname } },
  test: { environment: 'node', maxWorkers: 1, execArgv: ['--experimental-sqlite'], include: [
    'src/services/__tests__/payrollBonusNotifications.test.js',
    'src/services/__tests__/communicationsReadFailure.test.js',
    'src/services/__tests__/messaging.outboundSignature.test.js',
    'src/services/__tests__/communicationRecordDelivery.test.js',
    'src/services/__tests__/emailMobileLayout.test.js',
    'src/controllers/__tests__/payrollBonus.controller.test.js',
    'src/services/__tests__/payrollRequestedActions.test.js',
    'src/controllers/__tests__/externalMeetingPayroll.test.js',
    'src/routes/__tests__/codexAssistantPayroll.test.js'
  ] }
};
