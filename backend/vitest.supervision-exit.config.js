import base from './vitest.meeting-launch.config.js';

export default {
  ...base,
  test: {
    ...base.test,
    include: [
      'src/models/__tests__/supervisionPrompts.mysql.test.js',
      'src/services/__tests__/activeMeetingPrompts.test.js',
      'src/services/__tests__/meetingEndPermission.test.js',
      'src/controllers/__tests__/meetingSupervisionLaunch.test.js'
    ]
  }
};
