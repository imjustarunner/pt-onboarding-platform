import vue from '@vitejs/plugin-vue';
export default {
  root: new URL('.', import.meta.url).pathname,
  plugins: [vue()],
  resolve: { alias: { '@': new URL('./src', import.meta.url).pathname } },
  test: { environment: 'jsdom', restoreMocks: true, fileParallelism: false, maxWorkers: 1,
    include: ['src/components/unifiedInbox/__tests__/UnifiedContextPanel.ticketWork.test.js',
      'src/components/unifiedInbox/__tests__/UnifiedConversationThread.test.js'] }
};
