export default {
 root:new URL('.',import.meta.url).pathname,
 resolve:{alias:{vitest:new URL('../frontend/node_modules/vitest/dist/index.js',import.meta.url).pathname}},
 test:{environment:'node',env:{SKIP_DB_CONNECT:'1',SKIP_CLINICAL_DB_CONNECT:'1'},restoreMocks:true,include:[
  'src/services/__tests__/clientProgramRemoval.test.js',
  'src/services/__tests__/schoolPortalCorrections.mysql.test.js',
  'src/services/__tests__/schoolDocumentClassification.test.js',
  'src/controllers/__tests__/clientQuickView.test.js',
  'src/controllers/__tests__/schoolProviderAssignment.test.js',
  'src/services/__tests__/clientSessionSnapshot.mysql.test.js',
  'src/services/__tests__/schoolChartAttachment.test.js',
  'src/controllers/__tests__/schoolChartAttachmentView.test.js',
  'src/services/__tests__/paperPacketProcessing.test.js',
  'src/services/__tests__/paperPacketTask.test.js',
  'src/controllers/__tests__/paperPacketAccess.test.js',
  'src/controllers/__tests__/paperPacketTaskAccess.test.js',
  'src/controllers/__tests__/schoolPortalRoiBoundaries.test.js',
  'src/utils/__tests__/paperPacketClient.test.js'
 ]}
};
