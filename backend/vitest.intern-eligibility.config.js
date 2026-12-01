export default {
  root: new URL('.', import.meta.url).pathname,
  resolve: { alias: { vitest: new URL('../frontend/node_modules/vitest/dist/index.js', import.meta.url).pathname } },
  test: { environment: 'node', include: [
    'src/services/__tests__/internScheduling.test.js',
    'src/services/__tests__/staffCareEligibility.test.js',
    'src/services/__tests__/bachelorsServiceCodePolicy.test.js',
    'src/services/__tests__/scheduling.careEligibility.test.js',
    'src/services/__tests__/providerServiceOfferings.test.js',
    'src/services/__tests__/practiceCategories.service.test.js',
    'src/services/__tests__/billingRules.test.js',
    'src/services/__tests__/clinicalDiagnosisPolicy.service.test.js',
    'src/services/__tests__/clinicalDiagnosisPolicy.rules.test.js',
    'src/services/__tests__/narrivaSource.diagnosis.test.js',
    'src/controllers/__tests__/clientServiceCodeEligibility.test.js',
    'src/controllers/__tests__/clinicalNoteDraftContext.test.js',
    'src/controllers/__tests__/supervisedBillingReadiness.test.js',
    'src/controllers/__tests__/treatmentPlanRevisionResume.test.js',
    'src/controllers/__tests__/treatmentPlanStandaloneParse.test.js',
    'src/services/__tests__/feeSchedule.test.js',
    'src/services/__tests__/payrollAudit.test.js',
    'src/services/__tests__/intakeDraftReview.test.js',
    'src/services/__tests__/clinicalIntegration.catalogPreservation.test.js',
    'src/services/__tests__/narrivaServiceReference.test.js'
  ], restoreMocks: true }
};
