import {defineConfig} from 'vitest/config';
import vue from '@vitejs/plugin-vue';
// Image bytes were intentionally excluded from the source evidence export.
// These tests exercise component behavior; production assets remain a build gate.
const exportedAssetStub={name:'draft-concurrency-export-assets',enforce:'pre',
  resolveId(source){if(/\.(?:png|jpe?g|webp|gif|ico|svg)(?:\?url)?$/i.test(source))return `\0draft-test-asset:${source}`;},
  load(id){if(id.startsWith('\0draft-test-asset:'))return 'export default "/__evidence_test_asset__";';}
};
export default defineConfig({
  root:new URL('.',import.meta.url).pathname,plugins:[exportedAssetStub,vue()],
  resolve:{alias:{'@':new URL('./src',import.meta.url).pathname}},
  test:{environment:'jsdom',fileParallelism:false,include:[
    'src/components/schedule/__tests__/OfficeEventSessionNotePanel.test.js',
    'src/components/clinical/__tests__/DraftAppointmentRepair.test.js',
    'src/mobile/__tests__/MobileClinicalWorkspace.test.js'
  ]}
});
