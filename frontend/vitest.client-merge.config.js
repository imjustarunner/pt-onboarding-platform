import {defineConfig} from 'vitest/config';
import vue from '@vitejs/plugin-vue';
export default defineConfig({root:new URL('.',import.meta.url).pathname,plugins:[vue()],resolve:{alias:{'@':new URL('./src',import.meta.url).pathname}},test:{environment:'jsdom',fileParallelism:false,include:['src/components/admin/__tests__/ClientNameDuplicatesPanel*.test.js','src/components/admin/__tests__/IdentityReviewDrawer*.test.js','src/views/admin/__tests__/ClientManagementView.setup.test.js']}});
