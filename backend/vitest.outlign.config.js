export default {
  root: new URL('.', import.meta.url).pathname,
  resolve: { alias: { vitest: new URL('../frontend/node_modules/vitest/dist/index.js', import.meta.url).pathname } },
  test: { environment: 'node', maxWorkers: 2, include: ['src/controllers/__tests__/taskWorkspace.test.js', 'src/models/__tests__/taskWorkspaceScope.test.js'] }
};
