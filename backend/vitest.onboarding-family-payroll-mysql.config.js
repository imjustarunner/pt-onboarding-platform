export default {root:new URL('.',import.meta.url).pathname,
 resolve:{alias:{vitest:new URL('../frontend/node_modules/vitest/dist/index.js',import.meta.url).pathname}},
 test:{environment:'node',fileParallelism:false,maxWorkers:1,restoreMocks:true,testTimeout:30000,hookTimeout:60000,
 include:['src/services/__tests__/onboardingFamilyPayrollRelease.mysql.test.js',
 'src/services/__tests__/portalTransitionCampaign.mysql.test.js',
 'src/services/__tests__/meetingSupervisionAgreementSigning.mysql.test.js']}};
