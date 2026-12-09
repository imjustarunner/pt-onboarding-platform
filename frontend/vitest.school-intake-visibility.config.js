import { defineConfig } from 'vitest/config';
import vue from '@vitejs/plugin-vue';
export default defineConfig({
  root: new URL('.', import.meta.url).pathname, plugins: [vue()],
  test: { environment: 'jsdom', restoreMocks: true, include: [
    'src/views/admin/__tests__/UnassignedDocumentsView.packets.test.js',
    'src/views/admin/__tests__/UnfinishedDigitalFormsView.test.js',
    'src/views/admin/__tests__/SchoolIntakePacketNavigation.test.js'
  ] }
});
