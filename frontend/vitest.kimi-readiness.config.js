import { defineConfig } from 'vitest/config';
import vue from '@vitejs/plugin-vue';
export default defineConfig({root:new URL('.',import.meta.url).pathname,plugins:[vue({template:{transformAssetUrls:false}})],test:{environment:'jsdom',include:[
  'src/views/public/__tests__/KimiPublicWebsite.test.js',
  'src/views/__tests__/KimiCoachingIntake.test.js',
  'src/views/__tests__/PublicIntakeCaptchaLifecycle.test.js',
  'src/components/public-intake/__tests__/BirthDateInput.test.js',
  'src/components/admin/__tests__/CoachingPracticeSetup.test.js',
  'src/utils/__tests__/agencyOrganization.test.js',
  'src/utils/__tests__/notificationActions.test.js',
  'src/utils/__tests__/publicBrowserBranding.test.js',
  'src/utils/__tests__/independentBusinessAccess.test.js',
  'src/views/admin/__tests__/IndependentBusinessAccountView.test.js'
  ,'src/views/admin/__tests__/ClientManagementView.setup.test.js'
]}});
