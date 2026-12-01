import { defineConfig } from 'vitest/config';
import vue from '@vitejs/plugin-vue';
export default defineConfig({ plugins: [vue()], test: { environment: 'jsdom', include: [
  'src/components/hiring/__tests__/ReferenceWorkspace.test.js',
  'src/components/hiring/__tests__/ReferenceAnswers.test.js',
  'src/utils/__tests__/hiringReferenceDirectory.test.js',
  'src/views/__tests__/HiringReferenceForm.test.js'
] } });
