import vue from '@vitejs/plugin-vue';
export default {
  root: new URL('.', import.meta.url).pathname,
  plugins: [vue()],
  resolve: { alias: { '@': new URL('./src', import.meta.url).pathname } },
  test: { environment: 'jsdom', restoreMocks: true, fileParallelism: false, maxWorkers: 1,
    include: ['src/components/messages/__tests__/EmailWorkPanel.test.js',
      'src/components/messages/__tests__/PersonalChatArchive.test.js'] }
};
