import base from './vitest.conversa-candidate.config.js';
export default {
  ...base,
  test: {
    ...base.test, fileParallelism: false, maxWorkers: 1, testTimeout: 30000,
    include: [
      'src/**/__tests__/clientCareInsuranceLabels.test.js',
      'src/**/__tests__/chartInsuranceDocuments.test.js',
      'src/**/__tests__/chartClaimsScope.test.js',
      'src/**/__tests__/intakeDraftReview.test.js',
      'src/**/__tests__/noteAidIntakeSources.test.js',
      'src/**/__tests__/insuranceCards.scope.test.js',
      'src/**/__tests__/claimMdOriginalSigning.test.js',
      'src/**/__tests__/treatmentPlanApproval.mysql.test.js',
      'src/**/__tests__/planDiagnosisJustification.test.js',
      'src/**/__tests__/clinicalData.sessionNoteRace.test.js',
      'src/**/__tests__/narrivaChartFollowup.test.js'
    ]
  }
};
