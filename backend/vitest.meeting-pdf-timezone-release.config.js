import timezone from './vitest.scheduling-timezone-audit.config.js';
export default {...timezone,test:{...timezone.test,fileParallelism:false,include:[...new Set([...timezone.test.include,
'src/services/__tests__/meetingSettingsPolicy.test.js','src/services/__tests__/meetingInvitations.test.js',
'src/services/__tests__/meetingJoinPolicy.test.js','src/services/__tests__/meetingParticipants.test.js',
'src/services/__tests__/meetingReminders.test.js',
'src/services/__tests__/scheduledTrainingCreation.test.js','src/services/__tests__/scheduledTrainingRsvp.test.js',
'src/services/__tests__/supervisionRsvp.test.js','src/services/__tests__/supervisionRsvpSms.test.js',
'src/services/__tests__/scheduling.cancellationReceipts.test.js',
'src/services/__tests__/scheduling.meetingReservations.mysql.test.js','src/services/__tests__/hire.forms.test.js'
])]}};
