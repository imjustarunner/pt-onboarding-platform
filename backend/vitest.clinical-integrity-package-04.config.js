import previous from './vitest.clinical-integrity-package-03.config.js';
export default { ...previous, test: { ...previous.test, include: [...new Set([...previous.test.include,
  'src/services/__tests__/documentEncryptionAvailability.test.js',
  'src/services/__tests__/narrivaProgressEvidence.test.js', 'src/services/__tests__/importedDiagnosisEvidence.test.js',
  'src/controllers/__tests__/intakeSourceImport.test.js', 'src/services/__tests__/sessionAiPrivacy.test.js',
  'src/services/__tests__/clinicalSessionRecording.test.js', 'src/services/__tests__/clinicalNoteWriter.test.js', 'src/services/__tests__/narrivaReview.integration.test.js',
  'src/services/__tests__/clientClinicalRecordsImport.test.js', 'src/controllers/__tests__/ehrHistoricalIntake.test.js',
  'src/controllers/__tests__/intakeFinalizationConcurrency.test.js','src/services/__tests__/intakeImport.administrative.test.js'
])] } };
