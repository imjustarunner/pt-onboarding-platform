import {defineConfig} from 'vitest/config';
import vue from '@vitejs/plugin-vue';
export default defineConfig({root:new URL('.',import.meta.url).pathname,plugins:[vue()],test:{environment:'jsdom',fileParallelism:false,include:[
 'src/components/admin/__tests__/StaffMeetingHistory.test.js',
 'src/components/meetings/__tests__/InPersonMeeting*.test.js','src/components/meetings/__tests__/ManualMeetingLog.test.js','src/components/meetings/__tests__/MeetingTimeClaimsPanel.test.js',
 'src/components/schedule/__tests__/MeetingNotification*.test.js','src/components/meetings/__tests__/MeetingNotification*.test.js','src/components/guardian/__tests__/GuardianReminderSchedule.test.js','src/components/guardian/__tests__/GuardianAppointmentsPanel.test.js','src/components/schedule/__tests__/sessionNotificationEditor.test.js','src/components/schedule/__tests__/SessionNotificationEditor.policy.test.js','src/components/schedule/__tests__/AppointmentReminderSettings.test.js','src/components/schedule/__tests__/MeetingSettingsEditor.test.js','src/components/schedule/__tests__/SavedAppointmentEmail.test.js','src/components/schedule/__tests__/meetingReminderControls.test.js','src/components/schedule/__tests__/meetingSchedulingCleanup.test.js',
 'src/views/__tests__/MyMeetingsView.test.js','src/utils/__tests__/teamMeetingInvitationAccess.test.js','src/utils/__tests__/notificationActions.test.js','src/components/schedule/__tests__/ScheduledTraining*.test.js'
]}});
