import {defineConfig} from 'vitest/config';
import vue from '@vitejs/plugin-vue';
export default defineConfig({
  root:new URL('.',import.meta.url).pathname,
  plugins:[vue({template:{transformAssetUrls:{includeAbsolute:false}}})],
  test:{environment:'jsdom',maxWorkers:2,include:[
    'src/components/portal/__tests__/PortalNotificationSetup.test.js',
    'src/components/guardian/__tests__/AgencyCampaignContacts.test.js',
    'src/components/guardian/__tests__/GuardianProfessionalPortal.test.js',
    'src/components/guardian/__tests__/FamilyNotificationTextConsent.test.js',
    'src/components/guardian/__tests__/FamilyPortalExpansion.test.js',
    'src/components/guardian/__tests__/FamilyPortalRefinement.test.js'
  ]}
});
