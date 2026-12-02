export default {
  root:new URL('.',import.meta.url).pathname,
  resolve:{alias:{vitest:new URL('../frontend/node_modules/vitest/dist/index.js',import.meta.url).pathname}},
  test:{environment:'node',env:{SKIP_DB_CONNECT:'1'},restoreMocks:true,fileParallelism:false,
    include:['src/services/__tests__/portalTransition*.test.js','src/routes/__tests__/publicPortalTransitionTexts.test.js'],
    testTimeout:15000,hookTimeout:30000}
};
