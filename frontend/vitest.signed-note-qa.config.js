import { defineConfig } from 'vitest/config';
import vue from '@vitejs/plugin-vue';
import { realpathSync } from 'node:fs';
export default defineConfig({
  root: new URL('.', import.meta.url).pathname,
  plugins: [vue()],
  server: { fs: { allow: [new URL('..', import.meta.url).pathname, realpathSync(new URL('./node_modules', import.meta.url))] } },
  resolve: { alias: { '@': new URL('./src', import.meta.url).pathname } },
  test: { environment: 'jsdom', include: [
    'src/views/__tests__/NotesWorkspaceQueueLaunch.test.js',
    'src/views/__tests__/OfficeReviewView.test.js',
    'src/views/admin/__tests__/ClientManagementView.setup.test.js',
    'src/components/clinical/__tests__/ClinicalNoteAmendmentFlow.test.js'
  ] }
});
