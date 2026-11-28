import { defineConfig } from 'vitest/config';
import vue from '@vitejs/plugin-vue';
export default defineConfig({
  plugins: [vue()],
  resolve: { alias: { '@': new URL('./src', import.meta.url).pathname } },
  test: { environment: 'jsdom', include: [
    'src/components/tasks/__tests__/Outlign*.test.js',
    'src/components/tasks/__tests__/TasksNotesQueue.test.js',
    'src/composables/__tests__/outlignDigest.test.js',
    'src/navigation/__tests__/outlignNavigation.test.js'
  ] }
});
