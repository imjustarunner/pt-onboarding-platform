import { defineConfig } from 'vitest/config';
import vue from '@vitejs/plugin-vue';
import { fileURLToPath } from 'node:url';
export default defineConfig({
  plugins: [vue()],
  resolve: { alias: [{ find: /^(?:\.\.\/)+services\/api(?:\.js)?$/, replacement: fileURLToPath(new URL('./src/components/__tests__/fixtures/unconnectedApi.js', import.meta.url)) }] },
  test: {
    environment: 'jsdom',
    include: ['src/components/__tests__/QuizForm.review.test.js', 'src/utils/__tests__/trainingContentNormalize.review.test.js'],
    clearMocks: true
  }
});
