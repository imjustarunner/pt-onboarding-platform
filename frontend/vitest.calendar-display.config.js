import {defineConfig} from 'vitest/config';
import vue from '@vitejs/plugin-vue';
export default defineConfig({plugins:[vue()],resolve:{alias:{'@':new URL('./src',import.meta.url).pathname}},test:{environment:'jsdom',include:[
'src/components/schedule/__tests__/scheduleSettingsPrivacy.test.js',
'src/components/schedule/__tests__/scheduleLoading.test.js',
'src/components/schedule/__tests__/scheduleColorSettings.test.js',
'src/utils/__tests__/scheduleAppearance.test.js',
'src/utils/__tests__/scheduleDisplayDefaults.test.js',
'src/utils/__tests__/scheduleClientNames.test.js',
'src/utils/__tests__/scheduleLocationProjection.test.js'
],fileParallelism:false}});
