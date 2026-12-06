import {defineConfig} from 'vitest/config';
import vue from '@vitejs/plugin-vue';
export default defineConfig({root:new URL('.',import.meta.url).pathname,plugins:[vue()],test:{environment:'jsdom',fileParallelism:false,include:[
 'src/components/meetings/__tests__/InPersonMeeting*.test.js','src/components/meetings/__tests__/ManualMeetingLog.test.js','src/components/meetings/__tests__/MeetingTimeClaimsPanel.test.js',
 'src/components/schedule/__tests__/MeetingSettingsEditor.test.js','src/components/schedule/__tests__/meetingReminderControls.test.js','src/components/schedule/__tests__/meetingSchedulingCleanup.test.js',
 'src/views/__tests__/MyMeetingsView.test.js','src/utils/__tests__/teamMeetingInvitationAccess.test.js'
]}});
