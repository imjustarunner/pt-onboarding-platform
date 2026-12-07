export default {
 root:new URL('.',import.meta.url).pathname,
 resolve:{alias:{vitest:new URL('../frontend/node_modules/vitest/dist/index.js',import.meta.url).pathname}},
 test:{environment:'node',fileParallelism:false,restoreMocks:true,include:[
  'src/services/__tests__/clinicalSmsDirectory.mysql.test.js',
  'src/services/__tests__/privateMailboxAccess.test.js',
  'src/services/__tests__/messaging.conversationModel.test.js',
  'src/services/__tests__/messagesHubSender.test.js',
  'src/services/__tests__/messaging.quickViewSecureBoundary.test.js',
  'src/services/__tests__/messaging.hub.test.js',
  'src/services/__tests__/guardianCommunications.test.js',
  'src/services/__tests__/guardianCommunications.mysql.test.js',
  'src/services/__tests__/programParticipation.collations.mysql.test.js',
  'src/services/__tests__/calendarPerformance.mysql.test.js',
  'src/services/__tests__/guardianAccess.clinicalMiddleware.test.js',
  'src/services/__tests__/guardianAccess.sharedMessages.test.js',
  'src/services/mobile/__tests__/conversa.mysql.test.js',
  'src/services/mobile/__tests__/conversa.routes.test.js',
  'src/services/mobile/__tests__/policy.test.js',
  'src/controllers/__tests__/unifiedInboxAgencyBatch.test.js',
  'src/controllers/__tests__/unifiedInboxNavigation.test.js',
  'src/controllers/__tests__/departmentalTicketClaim.test.js',
  'src/services/__tests__/conversaAgencyReads.test.js',
  'src/services/__tests__/hubMessageQueue.protocol.mysql.test.js',
  'src/services/__tests__/notifyreDeliveryReconciliation.mysql.test.js',
  'src/services/__tests__/guardianSmsFailureNotice.mysql.test.js',
  'src/services/__tests__/guardianFailureEmailApprovalHold.test.js'
 ]}
};
