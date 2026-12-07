export default {
 root:new URL('.',import.meta.url).pathname,
 resolve:{alias:{vitest:new URL('../frontend/node_modules/vitest/dist/index.js',import.meta.url).pathname}},
 test:{environment:'node',env:{SKIP_DB_CONNECT:'1'},fileParallelism:false,include:[
  'src/services/__tests__/conversaReadState.test.js',
  'src/services/__tests__/conversaReadEntrypoints.test.js',
  'src/services/__tests__/mobileConversaReview.test.js',
  'src/services/__tests__/conversaChatArchive.test.js'
 ]}
};
