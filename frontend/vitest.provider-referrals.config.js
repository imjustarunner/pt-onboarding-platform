import {defineConfig} from 'vitest/config';
import vue from '@vitejs/plugin-vue';
export default defineConfig({root:new URL('.',import.meta.url).pathname,plugins:[vue()],test:{environment:'jsdom',setupFiles:['./src/test/setup.js'],restoreMocks:true,include:[
 'src/views/public/__tests__/PublicSecureReferral*.test.js','src/views/admin/__tests__/SecureReferralReview.test.js','src/components/admin/clientChart/__tests__/ProviderTreatmentPlanAssignments.test.js','src/components/admin/clientChart/__tests__/ClientTreatmentPlansPanel.progress.test.js','src/views/public/__tests__/PublicCareEntry.test.js','src/utils/__tests__/publicCareEntry.test.js','src/utils/__tests__/publicDomainRouting.test.js','src/components/public/__tests__/PublicWebsiteAnalytics.test.js','src/utils/__tests__/treatmentPlanEncounterEligibility.test.js'
]}});
