import vue from '@vitejs/plugin-vue';

export default {
  root: new URL('.', import.meta.url).pathname,
  plugins: [vue({ template: { transformAssetUrls: { includeAbsolute: false } } })],
  resolve: { alias: { '@': new URL('./src', import.meta.url).pathname } },
  test: {
    environment: 'jsdom',
    restoreMocks: true,
    fileParallelism: false,
    maxWorkers: 1,
    include: [
      'src/utils/__tests__/conversaReadContext.test.js',
      'src/components/messages/__tests__/MessagesWorkspace.readContext.test.js',
      'src/components/messages/__tests__/MessagesHubShell.readerLifecycle.test.js',
      'src/components/messages/__tests__/MessagesHubShell.threading.test.js',
      'src/components/messages/__tests__/MessagesHubShell.secureClientLink.test.js'
    ]
  }
};
