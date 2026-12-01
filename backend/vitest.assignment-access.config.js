export default {
  root:new URL('.',import.meta.url).pathname,
  resolve:{alias:{vitest:new URL('../frontend/node_modules/vitest/dist/index.js',import.meta.url).pathname}},
  test:{environment:'node',env:{SKIP_DB_CONNECT:'1'},fileParallelism:false,restoreMocks:true,include:[
    'src/services/__tests__/clinicalAssignmentAccess.test.js',
    'src/services/__tests__/clientChartImportAccess.test.js',
    'src/services/__tests__/billingReportClinicalSupervisor.test.js',
    'src/services/__tests__/managedBillingScope.test.js',
    'src/services/__tests__/secureSessionComments.test.js',
    'src/services/__tests__/clientOnboardingTask.test.js',
    'src/services/__tests__/clientOnboardingTaskSchema.test.js',
    'src/services/__tests__/narrivaAccess.scope.test.js',
    'src/services/mobile/__tests__/clientDirectory.test.js',
    'src/services/mobile/__tests__/clinicalPrivacy.mysql.test.js',
    'src/controllers/__tests__/mobileClinical.scope.test.js',
    'src/services/__tests__/providerServiceCaseload.test.js',
    'src/services/__tests__/clientCareReadAccess.test.js',
    'src/services/__tests__/clinicalSessionRecording.test.js',
    'src/controllers/__tests__/intakeFinalizationConcurrency.test.js',
    'src/controllers/__tests__/clientImportedIntakeRemoval.test.js',
    'src/controllers/__tests__/treatmentPlanSupervisorAccess.test.js',
    'src/controllers/__tests__/adultClinicalRetest.test.js',
    'src/controllers/__tests__/schoolPortalRoiBoundaries.test.js'
  ]}
};
