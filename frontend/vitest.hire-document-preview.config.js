import { defineConfig } from 'vitest/config';
import vue from '@vitejs/plugin-vue';

export default defineConfig({
  root: new URL('.', import.meta.url).pathname,
  plugins: [vue()],
  test: {
    environment: 'jsdom',
    include: ['src/components/documents/__tests__/PDFPreview.resizeReady.test.js', 'src/components/prehire/__tests__/HireDocumentPreview.test.js', 'src/views/__tests__/CandidatePreHirePortal.account.test.js']
  }
});
