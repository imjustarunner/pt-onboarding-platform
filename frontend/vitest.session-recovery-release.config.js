import base from './vitest.office-session-supervision.config.js';

export default {
  ...base,
  root: new URL('.', import.meta.url).pathname,
  test: {
    ...base.test,
    restoreMocks: true,
    include: [...new Set([
      ...base.test.include,
      'src/components/admin/__tests__/ClientReminderTextConsent.test.js',
      'src/components/schedule/__tests__/AppointmentRemindersPanel.policy.test.js',
      'src/utils/__tests__/guardianDirectory.test.js'
    ])]
  }
};
