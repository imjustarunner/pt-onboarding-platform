import {defineConfig} from 'vitest/config';
import vue from '@vitejs/plugin-vue';
export default defineConfig({root:new URL('.',import.meta.url).pathname,
plugins:[vue({template:{transformAssetUrls:false}})],
resolve:{alias:{'@':new URL('./src',import.meta.url).pathname}},
server:{fs:{allow:[new URL('.',import.meta.url).pathname,'/Users/mendez/PTOnboardingApp/frontend/node_modules']}},
test:{environment:'jsdom',globals:true,setupFiles:['./src/test/setup.js'],restoreMocks:true,fileParallelism:false,include:[
'src/components/schedule/__tests__/MeetingSettingsEditor.test.js','src/components/schedule/__tests__/officeSessionBookingFlow.test.js',
'src/components/schedule/__tests__/meetingDateReschedule.test.js','src/components/schedule/__tests__/supervisionScheduler.test.js','src/components/schedule/__tests__/SupervisionPresentersByDate.test.js','src/components/schedule/__tests__/meetingReminderControls.test.js',
'src/views/teamMeeting/__tests__/personalInvitation.test.js','src/components/meetings/__tests__/ScheduledTrainingPanel.test.js',
'src/views/__tests__/MeetingTimesView.test.js','src/components/prehire/__tests__/HireDocumentPreview.test.js','src/components/hiring/__tests__/CandidateInterviewDefaults.test.js',
'src/views/__tests__/CandidatePreHirePortal.account.test.js','src/utils/__tests__/activityTracker.test.js',
'src/services/__tests__/api.rateLimit.test.js','src/services/__tests__/api.accountAccess.test.js','src/services/__tests__/api.publicAuthForm.test.js','src/utils/__tests__/sessionDeadline.test.js'
]}});
