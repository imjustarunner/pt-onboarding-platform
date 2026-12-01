import {defineConfig} from 'vitest/config';
import vue from '@vitejs/plugin-vue';
export default defineConfig({root:new URL('.',import.meta.url).pathname,plugins:[vue()],test:{environment:'jsdom',include:[
 'src/views/admin/__tests__/HiringWorkspace.test.js',
 'src/views/__tests__/hire.setup.test.js',
 'src/components/hiring/__tests__/AgreementEvidence.test.js',
 'src/views/admin/__tests__/OnboardingWorkbench.test.js',
 'src/views/admin/__tests__/StartPreHire.nlu.test.js',
 'src/components/hiring/__tests__/ReferenceWorkspace.test.js',
 'src/components/hiring/__tests__/PrehireReferenceGate.test.js',
 'src/views/admin/__tests__/HiringDashboardCompanyScope.test.js'
]}});
