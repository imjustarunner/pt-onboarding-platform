export default {
 root:new URL('.',import.meta.url).pathname,
 cacheDir:process.env.PT_RELEASE_TEST_CACHE || new URL('./node_modules/.vite/onboarding-mysql',import.meta.url).pathname,
 resolve:{alias:{vitest:new URL('../frontend/node_modules/vitest/dist/index.js',import.meta.url).pathname}},
 test:{environment:'node',restoreMocks:true,maxWorkers:2,include:[
  'src/services/__tests__/hire.onboardingPacket.mysql.test.js',
  'src/services/__tests__/hire.peopleOperations.mysql.test.js',
  'src/services/__tests__/hire.username.mysql.test.js',
  'src/services/__tests__/hire.milestoneNotices.mysql.test.js',
  'src/models/__tests__/hire.profileIntegrity.mysql.test.js',
  'src/services/__tests__/clientTerminationWorkflow.mysql.test.js',
  'src/services/__tests__/staffVerbalReminderConsent.mysql.test.js',
  'src/services/__tests__/releaseCareHiring.mysql.test.js',
  'src/controllers/__tests__/adminSchoolAssignments.mysql.test.js',
  'src/services/__tests__/hire.inactiveDecision.mysql.test.js',
  'src/services/__tests__/scheduling.officeAutomaticBooking.mysql.test.js',
  'src/services/__tests__/scheduling.officeReconciliation.mysql.test.js',
  'src/services/__tests__/office1904Release.mysql.test.js',
  'src/services/mobile/__tests__/clinicalPrivacy.mysql.test.js',
  'src/services/__tests__/hire.onboardingWorkbench.mysql.test.js'
 ]}
};
