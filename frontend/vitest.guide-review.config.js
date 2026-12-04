import { defineConfig } from 'vitest/config';
import vue from '@vitejs/plugin-vue';

// Run the supplied training components without importing the omitted full-app router.
export default defineConfig({
  plugins: [vue()],
  test: {
    environment: 'jsdom',
    include: ['src/components/training/__tests__/GuideLessonDeck.test.js'],
    clearMocks: true
  }
});
