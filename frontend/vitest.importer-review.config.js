import { defineConfig } from 'vitest/config';
import vue from '@vitejs/plugin-vue';
import { fileURLToPath } from 'node:url';
export default defineConfig({
  plugins: [vue()],
  resolve: { alias: [{ find: /^(?:\.\.\/)+services\/api(?:\.js)?$/, replacement: fileURLToPath(new URL('./src/components/__tests__/fixtures/unconnectedApi.js', import.meta.url)) }] },
  test: { environment: 'jsdom', include: ['src/components/__tests__/TrainingPackageImporter.review.test.js'], clearMocks: true }
});
