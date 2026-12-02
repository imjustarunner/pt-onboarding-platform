export default {
 root:new URL('.',import.meta.url).pathname,
 resolve:{alias:{vitest:new URL('../frontend/node_modules/vitest/dist/index.js',import.meta.url).pathname}},
 test:{environment:'node',env:{SKIP_DB_CONNECT:'1'},fileParallelism:false,restoreMocks:true,include:[
  'src/services/__tests__/messaging.senderMailbox.test.js',
  'src/services/__tests__/messaging.workspaceMailboxType.test.js',
  'src/services/__tests__/messaging.outboundSignature.test.js',
  'src/services/__tests__/messaging.ssoCopy.test.js',
  'src/services/__tests__/messaging.personalSend.test.js',
  'src/services/__tests__/messaging.groupRouting.test.js',
  'src/services/__tests__/messaging.senderUnwrap.test.js',
  'src/services/__tests__/personalMailboxReplyRouting.test.js',
  'src/services/__tests__/providerAccountConversion.test.js'
 ]}
};
