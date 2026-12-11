import {defineConfig} from 'vitest/config';
import vue from '@vitejs/plugin-vue';
export default defineConfig({root:new URL('.',import.meta.url).pathname,plugins:[vue()],test:{environment:'jsdom',include:[
 'src/components/hiring/__tests__/IssuedAgreementPreview.test.js',
 'src/components/hiring/__tests__/PortalReminderDialog.test.js',
 'src/views/admin/__tests__/HiringPortalReminderEntries.test.js',
 'src/components/prehire/__tests__/HirePortalSupervisorWaiting.test.js',
 'src/views/admin/__tests__/OnboardingSupervisorWaiting.test.js',
 'src/components/supervision/__tests__/SupervisionAgreementCard.test.js',
 'src/components/supervision/__tests__/SupervisionAgreementsPanel.test.js',
 'src/utils/__tests__/notificationActions.test.js',
 'src/views/admin/__tests__/HiringWorkspace.test.js',
 'src/views/admin/__tests__/StaffDevelopmentProfile.test.js',
 'src/views/__tests__/hire.setup.test.js',
 'src/components/hiring/__tests__/AgreementEvidence.test.js',
 'src/views/admin/__tests__/OnboardingWorkbench.test.js',
 'src/views/admin/__tests__/StartPreHire.nlu.test.js',
 'src/components/hiring/__tests__/ReferenceWorkspace.test.js',
 'src/components/hiring/__tests__/PrehireReferenceGate.test.js',
 'src/views/admin/__tests__/HiringDashboardCompanyScope.test.js'
]}});
