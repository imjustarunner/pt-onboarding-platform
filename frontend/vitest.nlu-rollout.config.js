import base from './vitest.nlu-session-hub.config.js';
export default {...base,test:{...base.test,include:[...base.test.include,
 'src/components/tutoring/__tests__/TutoringSessionStudio.test.js',
 'src/components/tutoring/__tests__/InteractiveTeachingTools.test.js',
 'src/components/tutoring/__tests__/StudentBoardDevice.test.js',
 'src/components/tutoring/__tests__/TutoringWaitingActivities.test.js',
 'src/components/video/__tests__/VideoSessionRoom.test.js',
 'src/utils/__tests__/activityTracker.test.js',
 'src/utils/__tests__/liveMeetingPresence.test.js',
 'src/components/schedule/__tests__/AppointmentStaffTools.test.js',
 'src/components/schedule/__tests__/AppointmentSessionActions.test.js'
]}};
