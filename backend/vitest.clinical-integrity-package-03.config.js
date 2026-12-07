import baseline from './vitest.clinical-integrity-package.config.js';
export default {
  ...baseline,
  test: { ...baseline.test, hookTimeout: 30000, testTimeout: 20000, fileParallelism: false,
    include: [...new Set([...baseline.test.include,
      'src/services/__tests__/clinicalDraftHistory.test.js',
      'src/services/__tests__/clinicalDraftHistory.mysql.test.js',
      'src/controllers/__tests__/clinicalDraftHistoryRestore.test.js',
      'src/services/__tests__/clinicalDraftRecovery.test.js',
      'src/controllers/__tests__/clinicalDraftRecovery.controller.test.js',
      'src/middleware/__tests__/clinicalDraftRecoveryLogging.test.js',
      'src/services/__tests__/clinicalDraftDurabilityReadiness.test.js',
      'src/services/__tests__/clinicalDraftDurabilityReadiness.mysql.test.js',
      'src/services/__tests__/copayAttendance.test.js',
      'src/controllers/__tests__/progressNoteServiceDate.mysql.test.js',
      'src/controllers/__tests__/clinicalData.sessionNoteRace.test.js'
    ])]
  }
};
