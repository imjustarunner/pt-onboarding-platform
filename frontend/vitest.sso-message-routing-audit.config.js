import {defineConfig} from 'vitest/config';import vue from '@vitejs/plugin-vue';
export default defineConfig({root:new URL('.',import.meta.url).pathname,plugins:[vue()],
 resolve:{alias:{'@':new URL('./src',import.meta.url).pathname}},
 test:{environment:'jsdom',fileParallelism:false,restoreMocks:true,include:[
  'src/utils/__tests__/legacyFamilyPortal.test.js','src/utils/__tests__/workspaceDestination.test.js',
  'src/components/messages/__tests__/EmailComposer.test.js',
  'src/components/messages/__tests__/EmailComposerDock.integration.test.js',
  'src/components/messages/__tests__/MessagesHubShell.threading.test.js'
 ]}});
