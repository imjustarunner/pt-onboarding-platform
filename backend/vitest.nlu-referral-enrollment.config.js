export default {
  root: new URL('.', import.meta.url).pathname,
  resolve: { alias: {vitest:new URL('../frontend/node_modules/vitest/dist/index.js',import.meta.url).pathname} },
  test: { environment:'node', env:{ SKIP_DB_CONNECT:'1', SKIP_CLINICAL_DB_CONNECT:'1' }, restoreMocks:true, testTimeout:15000, include:[
    'src/services/__tests__/familyEnrollment.mysql.test.js',
    'src/services/__tests__/schoolClientReconciliation.test.js',
    'src/services/__tests__/collectiveContactReferral.mysql.test.js',
    'src/services/__tests__/tutoringIntakeScope.test.js',
    'src/services/__tests__/enrollmentCompletion.confirmation.test.js',
    'src/services/__tests__/enrollmentPortalAccess.test.js',
    'src/middleware/__tests__/reenrollmentPacket*.test.js',
    'src/routes/__tests__/secureReferral.routes.test.js'
  ] }
};
