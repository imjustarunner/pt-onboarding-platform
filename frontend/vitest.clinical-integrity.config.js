import { defineConfig } from 'vitest/config';
import vue from '@vitejs/plugin-vue';

export default defineConfig({
  root: new URL('.', import.meta.url).pathname,
  plugins: [vue()],
  resolve: { alias: { '@': new URL('./src', import.meta.url).pathname } },
  test: {
    environment: 'jsdom',
    include: [
      'src/utils/__tests__/clinicalSummaryProjection.test.js',
      'src/composables/__tests__/useClientClinicalResponses.integrity.test.js',
      'src/components/admin/clientChart/__tests__/ClientClinicalTab.integrity.test.js'
    ]
  }
});
