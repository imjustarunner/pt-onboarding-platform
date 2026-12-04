import portal from './vitest.portal-tasks.config.js';
export default {...portal,test:{...portal.test,hookTimeout:60000,testTimeout:30000,include:[...portal.test.include,
'src/controllers/__tests__/claimMdBatchActions.test.js','src/controllers/__tests__/scheduling.sharedOfficeBooking.test.js',
'src/services/__tests__/clientClinicalContext.service.test.js','src/services/__tests__/documentationQueue.sessionScope.test.js',
'src/services/__tests__/scheduling.ownedOfficeSession.test.js','src/services/__tests__/scheduling.officeAutomaticBooking.mysql.test.js',
'src/services/__tests__/narrivaReview.integration.test.js','src/services/__tests__/narrivaSubmissionReview.test.js','src/services/__tests__/billingWorkItems.mysql.test.js',
'src/services/__tests__/hire.jobDefaults.test.js','src/services/__tests__/hire.onboardingTrainingReview.test.js'
]}};
