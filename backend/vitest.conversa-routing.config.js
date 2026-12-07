export default {
  root:new URL('.',import.meta.url).pathname,
  resolve:{alias:{vitest:new URL('../frontend/node_modules/vitest/dist/index.js',import.meta.url).pathname}},
  test:{environment:'node',env:{SKIP_DB_CONNECT:'1'},fileParallelism:false,include:[
    'src/services/__tests__/communicationRoutingProvenance.test.js',
    'src/services/__tests__/communicationReviewerAccess.test.js',
    'src/services/__tests__/resolveUnknownSender.scope.test.js',
    'src/services/__tests__/senderTrust.tenant.test.js',
    'src/services/__tests__/messaging.senderReclassification.test.js',
    'src/services/__tests__/messaging.inboundHold.test.js',
    'src/services/__tests__/familyNotificationReplyRouting.test.js',
    'src/services/__tests__/familyNotificationReplyReleaseRegression.test.js',
    'src/services/__tests__/messaging.communicationReception.test.js',
    'src/services/__tests__/communicationResourceAccess.test.js',
    'src/services/__tests__/privateMailboxAccess.test.js'
  ]}
};
