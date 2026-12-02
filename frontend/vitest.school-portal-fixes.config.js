import {defineConfig} from 'vitest/config';
import vue from '@vitejs/plugin-vue';
export default defineConfig({root:new URL('.',import.meta.url).pathname,plugins:[vue()],
 resolve:{alias:{'@':new URL('./src',import.meta.url).pathname}},
 test:{environment:'jsdom',setupFiles:['./src/test/setup.js'],include:[
  'src/composables/__tests__/useClientSessionSnapshots.test.js',
  'src/composables/__tests__/useSchoolCareBridgeBranding.test.js',
  'src/components/clients/__tests__/SchoolPaperPacketWorkflow.test.js',
  'src/components/admin/clientChart/__tests__/ClientUpdateAssignments.test.js',
  'src/components/admin/__tests__/ClientAssignmentProfile.test.js',
  'src/utils/__tests__/schoolPortalLoader.test.js',
  'src/utils/__tests__/paperPacketClient.test.js',
  'src/utils/__tests__/supportingDocumentVisibility.test.js'
 ]}});
