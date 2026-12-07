import { defineConfig } from 'vitest/config';
import vue from '@vitejs/plugin-vue';

// The read-only evidence export deliberately excludes binary assets. Resolve
// those imports only in this behavioral test harness; image rendering and a
// production build still require the original repository's actual assets.
const exportedAssetStub = {
  name: 'evidence-export-test-assets',
  enforce: 'pre',
  resolveId(source) {
    if (/\.(?:png|jpe?g|webp|gif|ico|svg)(?:\?url)?$/i.test(source)) return `\0evidence-test-asset:${source}`;
  },
  load(id) {
    if (id.startsWith('\0evidence-test-asset:')) return 'export default "/__evidence_test_asset__";';
  }
};

export default defineConfig({
  root: new URL('.', import.meta.url).pathname,
  plugins: [exportedAssetStub, vue()],
  resolve: { alias: { '@': new URL('./src', import.meta.url).pathname } },
  test: {
    environment: 'jsdom',
    include: [
      'src/views/admin/__tests__/ClinicalNoteGeneratorView.smoke.test.js',
      'src/components/clinical/__tests__/TherapyNotesQuickGenerator.test.js',
      'src/utils/__tests__/noteAidLaunch.test.js'
    ]
  }
});
