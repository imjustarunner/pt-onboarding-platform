export default {root:new URL('.',import.meta.url).pathname,
  resolve:{alias:{vitest:new URL('../frontend/node_modules/vitest/dist/index.js',import.meta.url).pathname}},
  test:{environment:'node',include:[
    'src/services/__tests__/kimiReadiness.test.js',
    'src/controllers/__tests__/coachingInquiryFinalize.test.js',
    'src/controllers/__tests__/publicIntakeConsentSession.test.js',
    'src/services/__tests__/clientServiceCatalog.test.js',
    'src/services/__tests__/scheduling.kimiPaymentAndShare.test.js',
    'src/middleware/__tests__/independentBusinessAdmin.test.js',
    'src/controllers/__tests__/independentBusinessProfile.test.js',
    'src/middleware/__tests__/agencyAccessProfiles.test.js',
    'src/utils/__tests__/agencyAccessContext.test.js'
  ],restoreMocks:true}};
