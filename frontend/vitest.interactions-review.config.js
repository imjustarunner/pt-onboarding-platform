import { defineConfig } from 'vitest/config';
import vue from '@vitejs/plugin-vue';

export default defineConfig({
  plugins: [vue()],
  test: {
    environment: 'jsdom',
    include: ['src/components/training/__tests__/TrainingDecisionExplorer.test.js'],
    clearMocks: true
  }
});
