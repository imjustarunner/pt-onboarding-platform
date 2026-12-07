export default {
  root: new URL('.', import.meta.url).pathname,
  test: {
    environment: 'node',
    fileParallelism: false,
    include: [
      'src/utils/__tests__/clinicalDraftRevision.test.js',
      'src/utils/__tests__/clinicalDraftErrorSerialization.test.js',
      'src/models/__tests__/ClinicalNoteDraft.queueRecovery.test.js',
      'src/models/__tests__/ClinicalNoteDraft.sessionReuse.test.js',
      'src/models/__tests__/ClinicalNoteDraft.concurrency.mysql.test.js',
      'src/controllers/__tests__/clinicalNoteDraftContext.test.js',
      'src/controllers/__tests__/therapyNotesQuickGenerator.test.js',
      'src/services/__tests__/narrivaGenerationGuidance.test.js',
      'src/services/__tests__/clinicalDraftAppointmentRepair.test.js'
    ]
  }
};
