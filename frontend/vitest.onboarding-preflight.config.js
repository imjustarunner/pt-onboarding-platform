import vue from '@vitejs/plugin-vue';
import {realpathSync} from 'node:fs';
export default {
 root:new URL('.',import.meta.url).pathname,plugins:[vue()],
 cacheDir:process.env.PT_RELEASE_TEST_CACHE || new URL('./node_modules/.vite/onboarding-preflight',import.meta.url).pathname,
 resolve:{alias:{'@':new URL('./src',import.meta.url).pathname}},
 server:{fs:{allow:[new URL('..',import.meta.url).pathname,realpathSync(new URL('./node_modules',import.meta.url))]}},
 test:{environment:'jsdom',restoreMocks:true,maxWorkers:2,include:[
 'src/composables/__tests__/useAppointmentChange.test.js','src/composables/__tests__/AppointmentChangeWizard.test.js','src/components/schedule/__tests__/meetingDateReschedule.test.js',
 'src/components/schedule/__tests__/officeSessionBookingFlow.test.js','src/components/schedule/__tests__/appointmentReschedule.test.js','src/utils/__tests__/appointmentLocationChoices.test.js',
 'src/views/admin/__tests__/HiringWorkspace.test.js','src/views/admin/__tests__/HiringDashboardCompanyScope.test.js',
 'src/views/admin/__tests__/OnboardingWorkbench.test.js',
 'src/components/admin/__tests__/ClientReminderTextConsent.test.js','src/components/admin/__tests__/GuardianNotificationPreferences.test.js',
 'src/utils/__tests__/treatmentPlanPathway.test.js','src/utils/__tests__/credentialNormalization.supervisor.test.js',
 'src/views/__tests__/hire.*.test.js','src/views/__tests__/CandidatePreHirePortal.account.test.js',
 'src/components/hiring/__tests__/*.test.js','src/components/prehire/__tests__/HireUserSetup.test.js',
 'src/components/prehire/__tests__/HireDocumentPreview.test.js','src/components/careers/__tests__/hire.*.test.js',
 'src/views/admin/__tests__/StartPreHire.nlu.test.js',
 'src/utils/__tests__/hiringReferenceDirectory.test.js','src/views/__tests__/HiringReferenceForm.test.js',
 'src/views/__tests__/DashboardScheduleStartup.test.js','src/components/notes/__tests__/ServiceInformationIntegration.test.js',
 'src/components/schedule/__tests__/TutoringBookingOptionsRace.test.js'
 ]}
};
