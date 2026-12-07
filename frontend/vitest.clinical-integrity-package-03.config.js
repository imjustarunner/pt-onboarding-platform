import baseline from './vitest.clinical-integrity-package.config.js';
export default {
  ...baseline,
  test: { ...baseline.test, fileParallelism: false,
    include: [...new Set([...baseline.test.include,
      'src/components/clinical/__tests__/ClinicalDraftHistory.test.js',
      'src/components/clinical/__tests__/DraftTextComparison.test.js',
      'src/utils/__tests__/clinicalDraftRecovery.test.js'
    ])]
  }
};
