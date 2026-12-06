export default {
 root:new URL('.',import.meta.url).pathname,
 resolve:{alias:{vitest:new URL('../frontend/node_modules/vitest/dist/index.js',import.meta.url).pathname}},
 test:{environment:'node',fileParallelism:false,include:[
  'src/services/__tests__/packetWorkspace.mysql.test.js','src/services/__tests__/scheduling.meetingReservations.mysql.test.js','src/services/__tests__/staffMeeting*.test.js','src/services/__tests__/scheduledMeetingFinalization.test.js','src/services/__tests__/meetingPersonalCopies.test.js',
  'src/services/__tests__/meetingExpiry.test.js','src/services/__tests__/meetingAutoCompletion.test.js','src/services/__tests__/manualMeetingLog.test.js','src/services/__tests__/meetingCompensationPolicy.test.js','src/services/__tests__/meetingClaimRate.test.js',
  'src/services/__tests__/myMeetings.test.js','src/services/__tests__/meetingInvitations.test.js','src/services/__tests__/meetingRecipientIdentity.test.js',
  'src/services/__tests__/supervisionEmail.test.js','src/services/__tests__/supervisionEmailDelivery.test.js','src/services/__tests__/meetingSettingsPolicy.test.js',
  'src/services/__tests__/meetingParticipants.test.js','src/services/__tests__/meetingSettingsAccess.test.js',
  'src/controllers/__tests__/scheduledMeetingFinalizationAccess.test.js','src/controllers/__tests__/meetingLaunchAccess.test.js','src/controllers/__tests__/meetingCompensationAccess.test.js','src/controllers/__tests__/meetingAudienceScope.test.js',
  'src/services/__tests__/meetingJoinPolicy.test.js','src/utils/__tests__/scheduleCoworkerRoles.test.js'
 ]}
};
