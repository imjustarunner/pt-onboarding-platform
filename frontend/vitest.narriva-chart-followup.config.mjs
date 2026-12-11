import base from './vitest.conversa-reader.config.mjs';
export default {
  ...base,
  test: {
    ...base.test, fileParallelism: false, maxWorkers: 1, testTimeout: 30000,
    include: [
      'src/**/__tests__/ClinicalNoteGeneratorView.smoke.test.js',
      'src/**/__tests__/ClientClinicalContextEditor.test.js',
      'src/**/__tests__/ClinicalDiagnosisFields.test.js',
      'src/mobile/__tests__/MobileClinicalWorkspace.test.js',
      'src/**/__tests__/ClinicalDictationButton.test.js',
      'src/**/__tests__/TreatmentPlanApprovalPanel.test.js',
      'src/**/__tests__/ClientRecordsOverview.receipts.test.js',
      'src/**/__tests__/ClientClinicalTab.integrity.test.js',
      'src/**/__tests__/InsuranceCardTasks.test.js',
      'src/**/__tests__/CoverageVerification.test.js',
      'src/**/__tests__/clinicalIntakeSource.test.js',
      'src/**/__tests__/treatmentPlanDuration.test.js',
      'src/**/__tests__/narrivaChartFollowup.test.js'
    ]
  }
};
