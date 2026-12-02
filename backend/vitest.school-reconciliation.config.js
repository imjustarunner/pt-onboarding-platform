export default {root:new URL('.',import.meta.url).pathname,
 resolve:{alias:{vitest:new URL('../frontend/node_modules/vitest/dist/index.js',import.meta.url).pathname}},
 test:{environment:'node',env:{SKIP_DB_CONNECT:'1',SKIP_CLINICAL_DB_CONNECT:'1'},restoreMocks:true,testTimeout:15000,include:[
  'src/services/__tests__/familyEnrollment.mysql.test.js',
  'src/services/__tests__/schoolClientReconciliation.test.js',
  'src/services/__tests__/clientEnrollmentMerge.test.js',
  'src/services/__tests__/clientAffiliationMerge.test.js',
  'src/services/__tests__/claimMdSignedIdentityMerge.test.js',
  'src/services/__tests__/sessionMaterialEncryption.test.js',
  'src/services/__tests__/bulkClientProviderAssignment.test.js'
 ]}};
