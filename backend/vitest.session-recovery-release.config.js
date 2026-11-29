import timing from './vitest.scheduling-time-integrity.config.js';
import consent from './vitest.client-text-consent.config.js';

export default {
  ...timing,
  test: {
    ...timing.test,
    maxWorkers: 2,
    hookTimeout: 20000,
    testTimeout: 20000,
    include: [...new Set([
      ...timing.test.include,
      ...consent.test.include,
      'src/services/__tests__/appointmentRecurrence.test.js',
      'src/services/__tests__/sessionCommunicationTimeline.test.js',
      'src/services/__tests__/manualSessionReminder.test.js',
      'src/services/__tests__/sessionNotification.service.test.js',
      'src/services/__tests__/sessionNotificationWorker.test.js',
      'src/services/__tests__/sessionNotification.recipientIsolation.test.js',
      'src/services/__tests__/sessionNotification.affiliatedRecipients.test.js',
      'src/services/__tests__/sessionNotificationEmailReplies.test.js',
      'src/controllers/__tests__/guardianAccountWorkspace.test.js',
      'src/services/__tests__/guardianAccountStatus.test.js',
      'src/services/__tests__/sessionRecovery.mysql.test.js'
    ])]
  }
};
