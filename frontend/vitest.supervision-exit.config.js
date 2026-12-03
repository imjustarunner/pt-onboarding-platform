import base from './vitest.interview-video.config.js';

export default {
  ...base,
  test: {
    ...base.test,
    include: [
      'src/views/supervision/__tests__/SupervisionLeave.test.js',
      'src/components/supervision/__tests__/SupervisionLeaveControls.test.js',
      'src/components/meetings/__tests__/ActiveMeetingToasts.test.js',
      'src/components/meetings/__tests__/MeetingRouteHost.test.js',
      'src/views/teamMeeting/__tests__/TeamMeetingLeave.test.js',
      'src/components/meetings/__tests__/MeetingSessionExitPanel.test.js'
    ]
  }
};
