import concurrency from './vitest.draft-concurrency.config.js';

export default {
  ...concurrency,
  test: {
    ...concurrency.test,
    hookTimeout: 15000,
    testTimeout: 15000,
    include: [...new Set([
      ...concurrency.test.include,
      'src/utils/__tests__/clientDirectoryProviderScope.test.js',
      'src/controllers/__tests__/clientDirectoryScope.test.js',
      'src/controllers/__tests__/clientClinicalPscProjection.test.js',
      'src/controllers/__tests__/clientEnrollmentSource.test.js',
      'src/controllers/__tests__/phiDocumentsEnrollmentSource.test.js',
      'src/controllers/__tests__/publicEnrollmentClinicalSource.test.js',
      'src/controllers/__tests__/claimMdOriginalSigning.test.js',
      'src/services/__tests__/enrollmentClinicalSourceConsumers.test.js',
      'src/services/__tests__/intakeBriefingPrivacy.test.js',
      'src/services/__tests__/claimMdScreeningSource.test.js',
      'src/services/__tests__/claimMdH0002Screening.test.js',
      'src/controllers/__tests__/clientServiceCodeEligibility.test.js',
      'src/services/__tests__/clinicalDraftSessionContext.test.js',
      'src/services/__tests__/clinicalProgressSessionGate.test.js',
      'src/services/__tests__/clinicalSessionServiceChangeRevision.test.js',
      'src/services/__tests__/clinicalSessionServiceChange.mysql.test.js'
    ])]
  }
};
