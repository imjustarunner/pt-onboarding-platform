import base from './vitest.family-email.config.js';
export default {...base,test:{...base.test,env:{SKIP_DB_CONNECT:'1'},fileParallelism:false,exclude:['**/appointmentReplyTextPreferences.mysql.test.js'],include:[...base.test.include,
 'src/services/__tests__/familyNotificationReplyRouting.test.js',
 'src/services/__tests__/schoolSession*.test.js',
 'src/services/__tests__/sessionNotification*.test.js',
 'src/services/__tests__/appointmentReply*.test.js',
 'src/services/__tests__/bookingCancellationPolicy.service.test.js',
 'src/services/__tests__/scheduling.settlement.test.js',
 'src/services/__tests__/scheduling.changeService.test.js',
 'src/services/__tests__/scheduling.changeWorkflow.test.js',
 'src/services/__tests__/scheduling.changeNote.test.js',
 'src/services/__tests__/guardianSchoolAffiliations.test.js',
 'src/services/__tests__/guardianCancellation*.test.js',
 'src/services/__tests__/scheduling.scheduleNoticeBuffer.test.js',
 'src/services/__tests__/scheduling.cancellationReceipts.test.js',
 'src/services/__tests__/scheduling.dayCancellationEmail.test.js',
 'src/services/__tests__/scheduling.cancellation*.test.js'
]}};
