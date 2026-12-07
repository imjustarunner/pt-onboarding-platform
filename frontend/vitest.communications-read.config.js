import {defineConfig} from 'vitest/config';
import vue from '@vitejs/plugin-vue';
export default defineConfig({
 root:new URL('.',import.meta.url).pathname,plugins:[vue()],
 resolve:{alias:{'@':new URL('./src',import.meta.url).pathname}},
 test:{environment:'jsdom',maxWorkers:1,restoreMocks:true,include:[
  'src/components/messages/__tests__/HubSmsComposer.test.js',
  'src/components/messages/__tests__/MessagesHubShell.threading.test.js',
  'src/mobile/__tests__/MobileMessages.test.js',
  'src/components/quickView/__tests__/QuickView.messaging.test.js',
  'src/router/__tests__/organizationSelection.release.test.js',
      'src/components/messages/__tests__/MessagesHubShell.draftIsolation.test.js',
      'src/components/messages/__tests__/MessagesWorkspace.draftIsolation.test.js',
      'src/components/messages/__tests__/MessageThread.draftIsolation.test.js'
 ]}
});
