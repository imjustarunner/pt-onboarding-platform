export default {
 root:new URL('.',import.meta.url).pathname,
 resolve:{alias:{stream:'node:stream',vitest:new URL('../frontend/node_modules/vitest/dist/index.js',import.meta.url).pathname}},
 test:{environment:'node',fileParallelism:false,include:[
  'src/services/__tests__/packetWorkspace.mysql.test.js','src/services/__tests__/scheduling.meetingReservations.mysql.test.js','src/services/__tests__/guardianReminderSchedule.test.js','src/services/__tests__/guardianReminderPreferences.test.js','src/services/__tests__/guardianReminderOverrideAccess.test.js','src/services/__tests__/meetingNotification*.test.js','src/services/__tests__/meetingCommunications*.test.js','src/services/__tests__/hire.interviewEmail.test.js','src/services/__tests__/hire.interviewReminder.test.js','src/services/__tests__/hire.interviewSms.test.js','src/services/__tests__/staffMeeting*.test.js','src/services/__tests__/scheduledMeetingFinalization.test.js','src/services/__tests__/meetingPersonalCopies.test.js',
  'src/services/__tests__/meetingExpiry.test.js','src/services/__tests__/meetingAutoCompletion.test.js','src/services/__tests__/manualMeetingLog.test.js','src/services/__tests__/meetingCompensationPolicy.test.js','src/services/__tests__/meetingClaimRate.test.js',
  'src/services/__tests__/myMeetings.test.js','src/services/__tests__/meetingInvitations.test.js','src/services/__tests__/meetingRecipientIdentity.test.js',
  'src/services/__tests__/supervisionEmail.test.js','src/services/__tests__/supervisionEmailDelivery.test.js','src/services/__tests__/meetingSettingsPolicy.test.js',
  'src/services/__tests__/meetingParticipants.test.js','src/services/__tests__/meetingSettingsAccess.test.js',
  'src/controllers/__tests__/scheduledMeetingFinalizationAccess.test.js','src/controllers/__tests__/meetingLaunchAccess.test.js','src/controllers/__tests__/meetingCompensationAccess.test.js','src/controllers/__tests__/meetingAudienceScope.test.js',
  'src/services/__tests__/sessionNotification*.test.js','src/services/__tests__/sessionReminderPolicy.test.js','src/services/__tests__/meetingNotificationDispatcher.test.js','src/services/__tests__/sessionPreferenceSchedule.test.js','src/services/__tests__/guardianAppointmentAccess.test.js','src/services/__tests__/guardianPortalExpansion.test.js','src/services/__tests__/meetingReminders.test.js','src/services/__tests__/meetingScheduleChange*.test.js','src/services/__tests__/supervisionRsvp*.test.js','src/services/__tests__/meetingJoinPolicy.test.js','src/utils/__tests__/scheduleCoworkerRoles.test.js'
 ]}
};
